<?php

namespace PhotoDatabase\Database;

use ImagickException;
use JetBrains\PhpStorm\Pure;
use PDO;
use Pdo\Sqlite;
use PDOStatement;
use PhotoDatabase\Thumbnail;
use RuntimeException;
use stdClass;


/**
 * Class Exporter
 * Exports the source database to the target database
 */
class Exporter
{
    /** @var string */
    private string $pathTargetDb;

    /** @var string */
    private string $pathTargetImages;

    public const string SQL_UPDATEABLE = 'LastChange > DatePublished OR DatePublished IS NULL';

    /** Tables with data of an image, linked by the column ImgId */
    private const array IMAGE_TABLES = ['Exif', 'Xmp', 'Images_Themes', 'Images_Keywords', 'Images_ScientificNames', 'Images_Locations', 'Images_fts'];

    private string $pathSourceDb;

    /**
     * @param Sqlite $db
     * @param stdClass $config
     */
    #[Pure]
    public function __construct(private readonly Sqlite $db, stdClass $config)
    {
        $this->pathSourceDb = $config->paths->database;
        $this->pathTargetDb = $config->paths->targetDatabase;
        $this->pathTargetImages = $config->paths->targetImages;
    }

    /**
     * Query all new or modified records to process after copying the database.
     * Returns all records that either have never been published previously or have been changed between the last publishing.
     * @return false|PDOStatement
     */
    private function getRecords(): bool|PDOStatement
    {
        // Select all records from the source database that will be used to copy/delete images depending on their public status.
        // IMPORTANT: Do not limit SQL to only public ones by using the target database, because then you would miss deleting
        // thumbnails that changed state from public in previous export to private in this export
        // We purposely do not use WHERE IN, instead we update records in a loop one at a time after creation of
        // the thumbnail (since we don't use a transaction because journaling mode is off for speed)
        // Note: we need to query all private records te be able to remove them from the target database after copying
        $sql = "SELECT Id, ImgFolder, ImgFolder||'/'||ImgName Img, Public, ShowLoc, LastChange, DatePublished
            FROM Images
			WHERE ".self::SQL_UPDATEABLE;

        return $this->db->query($sql, PDO::FETCH_ASSOC);
    }

    /**
     * Set today's date to all new or modified records
     * @param Sqlite $db
     */
    private function setRecordsPublished(Sqlite $db): void
    {
        $time = time();
        $sql = 'UPDATE Images SET DatePublished = :time WHERE ('.self::SQL_UPDATEABLE.')';
        $stmtDateSrc = $db->prepare($sql);
        $stmtDateSrc->bindParam(':time', $time);
        $stmtDateSrc->execute();
    }

    /**
     * Reset DatePublished to null for all records of the given image folder.
     * This forces getRecords() to return all records of that folder instead of only the new or modified ones.
     * @param Sqlite $db
     * @param string $imgFolder
     */
    private function resetRecordsPublished(Sqlite $db, string $imgFolder): void
    {
        $sql = 'UPDATE Images SET DatePublished = NULL WHERE ImgFolder = :imgFolder';
        $stmt = $db->prepare($sql);
        $stmt->bindParam(':imgFolder', $imgFolder);
        $stmt->execute();
    }

    /**
     * Export database and images marked as public.
     * Just copies the whole database, then deletes unwanted records from it.
     * Creates a thumbnail from each exported image.
     * Warning: If the destination database file already exists, it will be overwritten.
     * @throws ImagickException
     */
    public function publish(): void
    {
        set_time_limit(0);

        $targetDb = $this->copyDatabase();
        $this->deletePrivateData($targetDb);    // before copying the images, because that might fail
        $this->copyImages($this->db, $targetDb);

        $this->setRecordsPublished($this->db);
        $this->setRecordsPublished($targetDb);
    }

    /**
     * Delete all data from the target database that is not meant to be public:
     * everything about images that are not public, and the coordinates of images with a hidden location.
     * Since the database is just copied over, this has to be done for *all* records every time.
     * Doing this only for changed/new records is not enough, because previously deleted ones get copied again.
     * @param Sqlite $targetDb
     */
    private function deletePrivateData(Sqlite $targetDb): void
    {
        // images never saved with the form have no public state (null), they are private as well
        $num = $targetDb->exec('DELETE FROM Images WHERE Public IS NOT 1');
        echo "deleted $num from table Images<br>";

        foreach (self::IMAGE_TABLES as $table) {
            $num = $targetDb->exec("DELETE FROM $table WHERE ImgId NOT IN (SELECT Id FROM Images)");
            echo "deleted $num from table $table<br>";
        }

        $targetDb->exec('UPDATE Images SET ImgLat = NULL, ImgLng = NULL WHERE ShowLoc = 0');
        $targetDb->exec('UPDATE Exif SET GPSAltitude = NULL, GPSLatitude = NULL, GPSLongitude = NULL
            WHERE ImgId IN (SELECT Id FROM Images WHERE ShowLoc = 0)');

        // deleted data stays readable in the search index and in the file until they are rebuilt
        $targetDb->exec("INSERT INTO Images_fts(Images_fts) VALUES('optimize')");
        $targetDb->exec('VACUUM');
    }

    /**
     * Republish the given image folder.
     * Resets DatePublished to null for all records of that folder first, so getRecords() will return
     * all of them instead of only the new or modified ones, then republishes everything using publish().
     * Warning: If the destination database file already exists, it will be overwritten.
     * @param string $imgFolder
     * @throws ImagickException
     */
    public function republish(string $imgFolder): void
    {
        $this->resetRecordsPublished($this->db, $imgFolder);
        $this->publish();
    }

    /**
     * Copy the database file to the target database file.
     * Note: The previous target database file will be overwritten.
     * @return Sqlite target database
     */
    private function copyDatabase(): Sqlite
    {
        if (copy($this->pathSourceDb, $this->pathTargetDb)) {
            return new Sqlite('sqlite:'.$this->pathTargetDb);
        }

        $err = error_get_last();
        throw new RuntimeException($err['message'], $err['code']);
    }

    /**
     * Copy images of new or modified records.
     * @param Sqlite $sourceDb
     * @param Sqlite $targetDb
     * @throws ImagickException
     */
    private function copyImages(Sqlite $sourceDb, Sqlite $targetDb): void
    {
        $arrData = $this->getRecords();

        // we need to update the dimensions in both databases, otherwise on the next export (database copy) the previous dimensions will be null (lost)
        $sqlUpdate = 'UPDATE Images SET ImgWidth = :iW, ImgHeight = :iH, ThumbWidth = :tW, ThumbHeight = :tH WHERE Id = :id';
        $stmtSrcUpdate = $sourceDb->prepare($sqlUpdate);
        $stmtTrgUpdate = $targetDb->prepare($sqlUpdate);

        foreach ($arrData as $row) {
            $destImg = $this->pathTargetImages.'/'.$row['Img'];
            // copy image and update dimensions in database
            if ($row['Public'] === 1) {
                $dir = $this->pathTargetImages.'/'.$row['ImgFolder'];
                $this->createImgDirectories($dir);
                $srcImg = __DIR__.'/../../../../dbprivate/images/'.$row['Img'];
                $dimensions = $this->copyImage($srcImg, $destImg);
                $params = [
                    ':iW' => $dimensions['imgWidth'],
                    ':iH' => $dimensions['imgHeight'],
                    ':tW' => $dimensions['thumbWidth'],
                    ':tH' => $dimensions['thumbHeight'],
                    ':id' => $row['Id']
                ];
                $stmtSrcUpdate->execute($params);
                $stmtTrgUpdate->execute($params);
                echo "exported $destImg {$row['Id']}<br>";
            } // delete records and previously copied images that are no longer public
            else {
                $this->deleteImage($destImg);
                echo "deleted $destImg {$row['Id']}<br>";
            }
        }
    }

    /**
     * Delete an image and its thumbnail from the filesystem.
     * @param string $img path of the image
     */
    public function deleteImage(string $img): void
    {
        foreach ([$img, str_replace('/images/', '/images/thumbs/', $img)] as $file) {
            if (is_file($file) && unlink(realpath($file)) === false) {
                throw new RuntimeException('could not delete image: '.$file);
            }
        }
    }

    /**
     * Creates a directory and a thumbnail directory for the image if it does not exist.
     * @param string $dir directory path
     */
    private function createImgDirectories(string $dir): void
    {
        if (!is_dir($dir)) {
            $created = mkdir($dir, 0755, true);
            if (!$created) {
                throw new RuntimeException('creating directory '.$dir.' failed.<br>');
            }
        }
        $dirThumbnails = str_replace('/images/', '/images/thumbs/', $dir);
        if (!is_dir($dirThumbnails)) {
            $created = mkdir($dirThumbnails, 0755, true);
            if (!$created) {
                throw new RuntimeException('Creating thumbnails directory '.$dir.' failed.<br>');
            }
        }
    }

    /**
     * Copy the image and create the thumbnail.
     * @param string $srcImg image path to the source
     * @param string $destImg image path to the destination
     * @return array<string, int> Associative array of calculated dimensions
     * @throws ImagickException
     */
    private function copyImage(string $srcImg, string $destImg): array
    {
        $this->deleteImage($destImg);   // for some reason copy cannot overwrite
        if (copy($srcImg, $destImg)) {
            $thumbnail = new Thumbnail();
            $destPath = str_replace('/images/', '/images/thumbs/', $destImg);
            $thumbnail->create($destImg, $destPath, $thumbnail->width);
            $imgSize = getimagesize($destImg);
            $thumbSize = getimagesize($destPath);

            return [
                'imgWidth' => $imgSize[0],
                'imgHeight' => $imgSize[1],
                'thumbWidth' => $thumbSize[0],
                'thumbHeight' => $thumbSize[1]
            ];
        } else {
            throw new RuntimeException('Copying of image from '.$srcImg.' to '.$destImg.' failed.');
        }
    }
}