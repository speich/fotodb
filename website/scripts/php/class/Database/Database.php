<?php

namespace PhotoDatabase\Database;

use PDO;
use Pdo\Sqlite;
use PhotoDatabase\ExifService;
use SQLite3;
use stdClass;
use function array_key_exists;
use function count;
use function in_array;
use function is_string;
use function strlen;


/**
 * Class to work with SQLite databases.
 * Creates the photo DB.
 *
 */
class Database
{
    /** @var Sqlite $sqlite db instance of SQLite */
    public Sqlite $sqlite;
    // paths are always appended to webroot ('/' or a subfolder) and start therefore with a folder name
    // and not with a slash, but end with a slash
    protected bool $hasActiveTransaction = false;    // absolute path where image originals are stored*/
    private $folderImageOriginal;    // keep track of open transactions
    private string $webroot = '/';
    private $exiftool;
    private $dbPath;
    private $pathImg;    // relative to this class

    /**
     * @constructor
     * @param stdClass $config
     */
    public function __construct(stdClass $config)
    {
        $this->pathImg = $config->paths->imagesWebRoot;
        $this->folderImageOriginal = $config->paths->imagesOriginal;
        $this->exiftool = $config->paths->exifTool;
        $this->dbPath = $config->paths->database;
    }

    /**
     * Connect to the SQLite photo database.
     *
     * If you set the argument $UseNativeDriver to true the native SQLite driver
     * is used instead of Sqlite.
     * @return Sqlite
     */
    public function connect(): Sqlite
    {
        if (!isset($this->sqlite)) {   // check if not already connected
            $options = [
                PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
                PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC
            ];
            $this->sqlite = new Sqlite('sqlite:'.$this->dbPath, null, null, $options);
            $isCreated = file_exists($this->dbPath);
            if (!$isCreated) {
                $this->createStructure();
            }
            // Do every time you connect since they are only valid during connection (not permanent)
            $this->sqlite->createAggregate(
                'GROUP_CONCAT',
                [$this, 'groupConcatStep'],
                [$this, 'groupConcatFinalize']);
            $this->sqlite->createFunction('STRTOTIME', [$this, 'strToTime']);
//				$this->Db->sqliteCreateFunction('LOCALE', array($this, 'GetSortOrder'), 1);
            $this->sqlite->exec('pragma short_column_names = 1');
        }

        return $this->sqlite;
    }

    /**
     * Creates the database structure.
     * @return void
     */
    private function createStructure(): void
    {
        $sql = 'BEGIN;
            CREATE TABLE Countries (
                Id INTEGER NOT NULL
                    PRIMARY KEY,
                NameEn TEXT,
                NameDe TEXT
            );
            
            CREATE TABLE FilmTypes (
                Id INTEGER NOT NULL
                    PRIMARY KEY,
                Name TEXT,
                Code TEXT
            );
            
            CREATE TABLE Images (
                Id INTEGER NOT NULL
                    PRIMARY KEY,
                ImgFolder TEXT,
                ImgName TEXT,
                ImgDateManual TEXT,
                ImgTechInfo TEXT,
                FilmTypeId INTEGER,
                RatingId INTEGER,
                DateAdded INTEGER,
                LastChange INTEGER,
                ImgDesc TEXT,
                ImgTitle TEXT,
                Public INTEGER,
                DatePublished INTEGER,
                ImgDateOriginal INTEGER,
                ImgLat FLOAT,
                ImgLng FLOAT,
                ShowLoc INTEGER DEFAULT 0,
                CountryId INTEGER,
                LicenseId INTEGER
            );
            
            CREATE TABLE Exif (
                Make TEXT,
                Model TEXT,
                ImageWidth INTEGER,
                ImageHeight INTEGER,
                FileSize TEXT,
                DateTimeOriginal INTEGER,
                ExposureTime TEXT,
                FNumber INTEGER,
                ISO INTEGER,
                ExposureProgram TEXT,
                MeteringMode TEXT,
                Flash TEXT,
                FocusDistance NUMERIC,
                ImgId INTEGER NOT NULL
                    CONSTRAINT Exif_Images_Id_fk
                        REFERENCES Images,
                GPSLatitude FLOAT,
                GPSLongitude FLOAT,
                GPSAltitude INTEGER,
                GPSAltitudeRef INTEGER,
                LensSpec TEXT,
                VibrationReduction TEXT,
                FileType TEXT,
                Lens TEXT,
                FocalLength TEXT,
                SyncDate TEXT DEFAULT NULL
            );
            
            CREATE UNIQUE INDEX Exif_ImgId_uindex
                ON Exif(ImgId);
            
            CREATE TABLE Images_Keywords (
                ImgId INTEGER NOT NULL,
                KeywordId INTEGER NOT NULL
            );
            
            CREATE TABLE Images_Locations (
                ImgId INTEGER,
                LocationId INTEGER
            );
            
            CREATE TABLE Images_ScientificNames (
                ImgId INTEGER NOT NULL,
                ScientificNameId INTEGER NOT NULL,
                SexId INTEGER NOT NULL,
                PRIMARY KEY (ImgId, ScientificNameId)
            );
            
            CREATE TABLE Images_Themes (
                ImgId INTEGER NOT NULL,
                ThemeId INTEGER NOT NULL
            );
            
            CREATE TABLE Images_fts_content (
                docid INTEGER
                    PRIMARY KEY,
                c0ImgId,
                c1ImgFolder,
                c2ImgName,
                c3ImgTitle,
                c4ImgDesc,
                c5Theme,
                c6Country,
                c7Keywords,
                c8Locations,
                c9CommonNames,
                c10ScientificNames,
                c11Subject,
                c12Rating,
                c13ImgTitlePrefixes,
                c14ImgDescPrefixes,
                c15KeywordsPrefixes,
                c16CommonNamesPrefixes
            );
            
            CREATE TABLE Images_fts_docsize (
                docid INTEGER
                    PRIMARY KEY,
                size BLOB
            );
            
            CREATE TABLE Images_fts_segdir (
                level INTEGER,
                idx INTEGER,
                start_block INTEGER,
                leaves_end_block INTEGER,
                end_block INTEGER,
                root BLOB,
                PRIMARY KEY (level, idx)
            );
            
            CREATE TABLE Images_fts_segments (
                blockid INTEGER
                    PRIMARY KEY,
                block BLOB
            );
            
            CREATE TABLE Images_fts_stat (
                id INTEGER
                    PRIMARY KEY,
                value BLOB
            );
            
            CREATE TABLE Keywords (
                Id INTEGER NOT NULL
                    PRIMARY KEY,
                NameDe TEXT
            );
            
            CREATE TABLE LicenseTypes (
                Id INTEGER NOT NULL
                    CONSTRAINT LicenseTypes_pk
                        PRIMARY KEY AUTOINCREMENT,
                NameEn TEXT
            );
            
            CREATE TABLE Licenses (
                Id INTEGER NOT NULL
                    CONSTRAINT Licences_Id_pk
                        PRIMARY KEY AUTOINCREMENT,
                Name TEXT NOT NULL,
                LabelEn TEXT,
                LabelDe TEXT,
                UrlLink TEXT,
                UrlLogo TEXT
            );
            
            CREATE TABLE Locations (
                Id INTEGER NOT NULL
                    PRIMARY KEY,
                Name VARCHAR(1024)
            );
            
            CREATE TABLE Locations_Countries (
                LocationId INTEGER,
                CountryId INTEGER
            );
            
            CREATE TABLE Rating (
                Id INTEGER NOT NULL
                    PRIMARY KEY,
                Name VARCHAR2,
                Value INTEGER
            );
            
            CREATE TABLE ScientificNames (
                Id INTEGER NOT NULL
                    PRIMARY KEY,
                NameDe TEXT,
                NameEn TEXT,
                NameLa TEXT,
                ThemeId INTEGER DEFAULT NULL
            );
            
            CREATE TABLE Sexes (
                Id INTEGER NOT NULL
                    PRIMARY KEY,
                NameEn TEXT,
                NameDe TEXT,
                Symbol TEXT
            );
            
            CREATE TABLE SubjectAreas (
                Id INTEGER NOT NULL
                    PRIMARY KEY,
                NameDe TEXT,
                NameEn TEXT
            );
            
            CREATE TABLE Themes (
                Id INTEGER NOT NULL
                    PRIMARY KEY,
                NameDe TEXT,
                SubjectAreaId INTEGER,
                NameEn TEXT
            );
            
            CREATE TABLE Xmp (
                ImgId INT
                    CONSTRAINT Xmp_Images_Id_fk
                        REFERENCES Images,
                CropTop FLOAT,
                CropLeft FLOAT,
                CropBottom FLOAT,
                CropRight FLOAT,
                CropAngle FLOAT,
                SyncDate TEXT DEFAULT NULL
            );
            
            CREATE UNIQUE INDEX Xmp_ImgId_uindex
                ON Xmp(ImgId);
            
            CREATE TABLE sqlite_master (
                type TEXT,
                name TEXT,
                tbl_name TEXT,
                rootpage INT,
                sql TEXT
            );
            
            CREATE TABLE sqlite_sequence (
                name,
                seq
            );
            
            CREATE TABLE sqlite_stat1 (
                tbl,
                idx,
                stat
            );
                        
            COMMIT;';
        $this->sqlite->exec($sql);
        //    print_r($this->db->errorInfo());
    }

    /**
     * Returns the file name of the database.
     * @return string
     */
    public function getDbName(): string
    {
        $parts = pathinfo($this->dbPath);

        return $parts['filename'];
    }

    /**
     * Insert new image data.
     *
     * Inserts the Images row with folder/name derived from the web path, reads the exif data
     * and returns the new image id. Returns null if the image is already in the database.
     * @param string $img image file including web root path, e.g. /dbprivate/images/us002/x.jpg
     * @return int|null new image id
     */
    public function insertImage(string $img): ?int
    {
        $imgFolder = str_replace($this->getWebRoot().ltrim($this->getPath('Img'), '/'), '', $img);   // remove web images folder path part
        $imgName = substr($imgFolder, strrpos($imgFolder, '/') + 1);
        $imgFolder = trim(str_replace($imgName, '', $imgFolder), '/');
        $sql = 'SELECT Id FROM Images WHERE ImgFolder = :imgFolder AND ImgName = :imgName';
        $stmt = $this->sqlite->prepare($sql);
        $stmt->bindParam(':imgName', $imgName);
        $stmt->bindParam(':imgFolder', $imgFolder);
        $stmt->execute();
        if ($stmt->fetch()) {
            return null;
        }
        $sql = 'INSERT INTO Images (Id, ImgFolder, ImgName, DateAdded, LastChange)
			VALUES (NULL, :imgFolder, :imgName,'.time().','.time().')
			ON CONFLICT DO NOTHING';    // unique index on folder and name, in case another request was faster
        $stmt = $this->sqlite->prepare($sql);
        $stmt->bindParam(':imgName', $imgName);
        $stmt->bindParam(':imgFolder', $imgFolder);
        $stmt->execute();
        if ($stmt->rowCount() === 0) {
            return null;
        }
        $imgId = (int)$this->sqlite->lastInsertId();
        // insert exif data
        $this->handleExif($imgId, $imgFolder.'/'.$imgName);

        return $imgId;
    }

    /**
     * Load image data as an array for the edit form.
     * Returns an associative array with keys Id, Themes, Keywords, ScientificNames and Locations.
     * Each key corresponds with the form data structure (see updateAll()).
     * Returns null if the image does not exist in the database.
     * @param int $imgId image id
     * @return array|null
     */
    public function loadImage(int $imgId): ?array
    {
        $sql = 'SELECT Id, ImgFolder, ImgName, ImgDateManual, ImgTechInfo, FilmTypeId, RatingId,
			DateAdded, LastChange, ImgDesc, ImgTitle, Public, DatePublished,
			ImgDateOriginal, ImgLat, ImgLng, ShowLoc, CountryId
			FROM Images WHERE Id = :ImgId';
        $stmt = $this->sqlite->prepare($sql);
        $stmt->bindParam(':ImgId', $imgId);
        $stmt->execute();
        $row = $stmt->fetch();
        if (!$row) {
            return null;
        }
        $data = ['Image' => $this->formatImageDates($row)];

        // themes
        $sql = 'SELECT ThemeId FROM Images_Themes WHERE ImgId = :ImgId';
        $stmt = $this->sqlite->prepare($sql);
        $stmt->bindParam(':ImgId', $imgId);
        $stmt->execute();
        $data['Themes'] = [];
        foreach ($stmt->fetchAll() as $row) {
            $data['Themes'][] = ['Id' => (int)$row['ThemeId']];
        }

        // keywords
        $sql = 'SELECT NameDe, KeywordId FROM Images_Keywords IK
			INNER JOIN Keywords ON IK.KeywordId = Keywords.Id
			WHERE ImgId = :ImgId';
        $stmt = $this->sqlite->prepare($sql);
        $stmt->bindParam(':ImgId', $imgId);
        $stmt->execute();
        $data['Keywords'] = [];
        foreach ($stmt->fetchAll() as $row) {
            $data['Keywords'][] = ['Id' => (int)$row['KeywordId'], 'NameDe' => $row['NameDe']];
        }

        // species
        $sql = 'SELECT isn.ScientificNameId, isn.SexId,
                sn.NameDe, sn.NameEn, sn.NameLa,
                ss.NameEn SexEn, ss.NameDe SexDe
			FROM Images_ScientificNames isn
			INNER JOIN ScientificNames sn ON isn.ScientificNameId = sn.Id
			INNER JOIN Sexes ss ON isn.SexId = ss.Id
			WHERE ImgId = :ImgId';
        $stmt = $this->sqlite->prepare($sql);
        $stmt->bindParam(':ImgId', $imgId);
        $stmt->execute();
        $data['ScientificNames'] = [];
        foreach ($stmt->fetchAll() as $row) {
            $data['ScientificNames'][] = [
                'Id' => (int)$row['ScientificNameId'],
                'NameDe' => $row['NameDe'],
                'NameEn' => $row['NameEn'],
                'NameLa' => $row['NameLa'],
                'SexId' => (int)$row['SexId'],
                'SexText' => $row['SexDe']
            ];
        }

        // locations
        // TODO: find solution to location name might occur twice but in a different country
        $sql = 'SELECT il.LocationId LocId, l.Name LocName, countryId FROM Images_Locations il
			INNER JOIN Locations l ON il.LocationId = l.Id
			INNER JOIN Locations_Countries lc ON l.Id = lc.LocationId
			WHERE ImgId = :ImgId';
        $stmt = $this->sqlite->prepare($sql);
        $stmt->bindParam(':ImgId', $imgId);
        $stmt->execute();
        $data['Locations'] = ['CountryId' => '', 'items' => []];
        foreach ($stmt->fetchAll() as $row) {
            if ($data['Locations']['CountryId'] === '') {
                $data['Locations']['CountryId'] = (string)$row['CountryId'];
            }
            $data['Locations']['items'][] = ['Id' => (int)$row['LocId'], 'Name' => $row['LocName']];
        }

        return $data;
    }

    /**
     * Formats the date columns of an Images row like the old XML form data, e.g. d.m.Y H:i:s.
     * @param array $row
     * @return array
     */
    private function formatImageDates(array $row): array
    {
        foreach ($row as $key => $val) {
            if ($key !== 'ImgDateManual' && $val !== null && $val !== '' && str_contains($key, 'Date')) {
                $row[$key] = date('d.m.Y H:i:s', $val);
            } elseif ($key === 'LastChange' && $val !== null && $val !== '') {
                $row[$key] = date('d.m.Y H:i:s', $val);
            }
        }

        return $row;
    }

    /**
     * @return string
     */
    private function getWebRoot(): string
    {
        return $this->webroot;
    }

    /**
     * Provides access to the different paths in the FotoDB project.
     * @param string $name
     * @return string
     */
    public function getPath(string $name): string
    {
        $path = '';
        switch ($name) {
            case 'WebRoot':
                $path = $this->getWebRoot();
                break;   // redundant, but for convenience
            case 'Db':
                $path = $this->dbPath;
                break;
            case 'Img':
                $path = $this->pathImg;
                break;
            case 'ImgOriginal':
                $path = $this->folderImageOriginal;
        }

        return $path;   // pdo functions need full path to work with subfolders on windows
    }

    /**
     * Open a transaction with a flag that you can check if it is already started.
     * PDO would throw an error if you opened a transaction which is already open
     * and does not provide a means of checking status. So use this method instead
     * together with Commit and RollBack.
     * @return bool
     */
    public function beginTransaction(): bool
    {
        if ($this->hasActiveTransaction === true) {
            return false;
        }
        $this->hasActiveTransaction = $this->sqlite->beginTransaction();

        return $this->hasActiveTransaction;
    }

    /**
     * Insert or update EXIF and XMP data.
     * @param int $imgId image id
     * @param string $imgSrc image source (path)
     * @return void
     */
    private function handleExif(int $imgId, string $imgSrc): void
    {
        $exifData = $this->getExif($imgSrc);
        if ($exifData !== false && count($exifData) > 0) {
            if (!$this->upsertExif($imgId, $exifData)) {
                echo 'inserting Exif data failed';
            }
            if (array_key_exists('XMP', $exifData) && !$this->upsertXmp($imgId, $exifData['XMP'])) {
                echo 'inserting XMP data failed';
            }
        }

    }

    /**
     * Executes the exif service and returns the read image exif and xmp data.
     * @param string $imgSrc image name and folder
     * @return false|array
     */
    public function getExif(string $imgSrc): false|array
    {
        // TODO: use https://github.com/tsmgeek/ExifTool_PHP_Stayopen
        $img = $this->folderImageOriginal.'/'.$imgSrc;
        $exifService = new ExifService($this->exiftool);

        return $exifService->getData($img);
    }

    /**
     * Insert or replace exif data read from the image into fotodb.
     * The image coordinates are only set from exif if the image does not have any yet.
     * Returns true on success or false on failure.
     *
     * @param int $imgId image id
     * @param array $exifData exif data
     * @return bool
     * @internal param int $img image database id
     */
    public function upsertExif(int $imgId, array $exifData): bool
    {
        // note: Scanned slides have a lot of empty exif data
        $arrExif = $this->mapExif($exifData);
        if (count($arrExif) > 0) {
            $sqlTemp = '';
            $sql = 'INSERT OR REPLACE INTO Exif (ImgId,';   // deletes row first if conflict occurs
            foreach ($arrExif as $key => $val) {   // column names
                $sqlTemp .= "$key,";
            }
            $sql .= rtrim($sqlTemp, ',').', SyncDate) VALUES (:ImgId,';
            $sqlTemp = '';
            foreach ($arrExif as $key => $val) {   // column data
                if (str_contains($key, 'Date')) {
                    if ($val !== '' && strtotime($val)) {
                        $sqlTemp .= "'".$this->escapeString(strtotime($val))."',";
                    } else {
                        $sqlTemp .= 'NULL,';
                    }
                } else {
                    $sqlTemp .= "'".$this->escapeString($val)."',";
                }
            }
            $sql .= rtrim($sqlTemp, ',').', CURRENT_TIMESTAMP);';
            $stmt = $this->sqlite->prepare($sql);
            $stmt->bindParam(':ImgId', $imgId);
            $stmt->execute();
            // Use exif DateTimeOriginal also as column value in the Images table, but
            // not in case of scanned slides which have only date of scanning.
            if ($arrExif['Model'] !== 'Nikon SUPER COOLSCAN 5000 ED' && $arrExif['DateTimeOriginal'] !== '') {
                $sql = 'UPDATE Images SET ImgDateOriginal = :Date WHERE Id = :ImgId';
                $stmt = $this->sqlite->prepare($sql);
                $stmt->bindParam(':ImgId', $imgId);
                $date = strtotime($arrExif['DateTimeOriginal']);
                $stmt->bindParam(':Date', $date);
                $stmt->execute();
            }
            // Coordinates from exif must never overwrite existing ones, which might have been corrected manually on the map.
            if ($arrExif['GPSLatitude'] !== '') {
                $sql = "UPDATE Images SET ImgLat = :lat, ImgLng = :lng WHERE Id = :imgId
                    AND COALESCE(ImgLat, '') = '' AND COALESCE(ImgLng, '') = ''";
                $stmt = $this->sqlite->prepare($sql);
                $stmt->bindParam(':imgId', $imgId);
                $stmt->bindParam(':lat', $arrExif['GPSLatitude']);
                $stmt->bindParam(':lng', $arrExif['GPSLongitude']);
                $stmt->execute();
            }

            return true;
        }

        return false;
    }

    /**
     * Map exif data to an array with keys matching database columns to insert data into.
     * Depending on the type, either image data from the original image is read (other analog directory)
     * or exif data from the effectively selected image is used.
     * @param array $arrExif
     * @return array
     */
    public function mapExif($arrExif): array
    {
        $data = [];
        $exif = $arrExif['EXIF'] ?? [];
        $makerNotes = $arrExif['MakerNotes'] ?? [];
        $composite = $arrExif['Composite'] ?? [];
        $data['ImageWidth'] = $arrExif['XMP']['ImageWidth'] ?? ($exif['ImageWidth'] ?? '');    // exif does not report correct image size
        $data['ImageHeight'] = $arrExif['XMP']['ImageHeight'] ?? ($exif['ImageHeight'] ?? '');
        $data['DateTimeOriginal'] = $exif['DateTimeOriginal'] ?? '';
        $data['ExposureTime'] = $exif['ExposureTime'] ?? '';
        $data['FNumber'] = $exif['FNumber'] ?? '';
        $data['ISO'] = $exif['ISO'] ?? '';
        $data['ExposureProgram'] = $exif['ExposureProgram'] ?? '';
        $data['MeteringMode'] = $exif['MeteringMode'] ?? '';
        $data['Flash'] = $exif['Flash'] ?? '';
        $data['FocusDistance'] = $makerNotes['FocusDistance'] ?? '';

        // --- position: resolved to signed decimal degrees for ImgLat/ImgLng ---
        [$lat, $lng] = $this->extractGpsCoordinates($arrExif);
        $data['GPSLatitude'] = $lat ?? '';
        $data['GPSLongitude'] = $lng ?? '';
        // --- altitude: raw EXIF value, XMP as fallback; stored as-is ---
        $data['GPSAltitude'] = $exif['GPSAltitude'] ?? ($xmp['GPSAltitude'] ?? '');
        $data['GPSAltitudeRef'] = $exif['GPSAltitudeRef'] ?? ($xmp['GPSAltitudeRef'] ?? '');

        $data['VibrationReduction'] = $makerNotes['VibrationReduction'] ?? '';
        foreach ($arrExif['Files'] ?? [] as $file) {
            if (strtolower($file['FileType']) !== 'xmp') {
                $data['FileType'] = $file['FileType'];
                $data['FileSize'] = $file['FileSize'];
            }
        }
        $data['Lens'] = $exif['Lens'] ?? '';
        $data['LensSpec'] = $exif['LensSpec'] ?? '';
        if ($data['LensSpec'] === '') {
            $data['LensSpec'] = $composite['LensID'] ?? '';
        }
        $data['FocalLength'] = $exif['FocalLength'] ?? '';
        $data['Make'] = $exif['Make'] ?? 'Nikon';
        $data['Model'] = $exif['Model'] ?? 'Nikon SUPER COOLSCAN 5000 ED';

        return $data;
    }

    /**
     * Resolve the position into signed decimal degrees. Order mirrors the JS:
     * Composite (needs exiftool -a) -> XMP -> raw EXIF GPS IFD -> Composite:GPSPosition.
     *
     * @return array{0: ?float, 1: ?float} [latitude, longitude] or [null, null]
     */
    private function extractGpsCoordinates(array $arrExif): array
    {
        $comp = $arrExif['Composite'] ?? [];
        $xmp = $arrExif['XMP'] ?? [];
        $exif = $arrExif['EXIF'] ?? [];

        // 1) Composite: already signed
        if (isset($comp['GPSLatitude'], $comp['GPSLongitude'])) {
            return [
                $this->parseGpsAngle($comp['GPSLatitude'], 'lat'),
                $this->parseGpsAngle($comp['GPSLongitude'], 'lng'),
            ];
        }
        // 2) XMP: single tag, hemisphere letter appended ("9.553278 N").
        if (isset($xmp['GPSLatitude'], $xmp['GPSLongitude'])) {
            return [
                $this->parseGpsAngle($xmp['GPSLatitude'], 'lat'),
                $this->parseGpsAngle($xmp['GPSLongitude'], 'lng'),
            ];
        }
        // 3) raw EXIF GPS IFD: unsigned value, sign lives in the Ref tag.
        if (isset($exif['GPSLatitude'], $exif['GPSLongitude'])) {
            return [
                $this->parseGpsAngle($exif['GPSLatitude'], 'lat', $exif['GPSLatitudeRef'] ?? null),
                $this->parseGpsAngle($exif['GPSLongitude'], 'lng', $exif['GPSLongitudeRef'] ?? null),
            ];
        }
        // 4) last resort: "9.553278 N, 83.809240 W"
        if (isset($comp['GPSPosition'])
            && preg_match('/([+-]?\d+(?:\.\d+)?)\s*([NS])[,; ]+\s*([+-]?\d+(?:\.\d+)?)\s*([EW])/i',
                $comp['GPSPosition'], $m)) {
            return [
                $this->parseGpsAngle($m[1], 'lat', $m[2]),
                $this->parseGpsAngle($m[3], 'lng', $m[4]),
            ];
        }

        return [null, null];
    }

    /**
     * Parse an angle like "+9.553278", "83.809240 W" or "9.553278" into signed degrees.
     *
     * @param string|null $ref Optional hemisphere: N/S for lat, E/W for lng.
     */
    private function parseGpsAngle(mixed $value, string $axis, ?string $ref = null): ?float
    {
        $str = trim((string)$value);
        if ($str === '' || !preg_match('/^([+-]?\d+(?:\.\d+)?)\s*([NSEW])?$/i', $str, $m)) {
            return null;
        }
        $degrees = (float)$m[1];
        $hemisphere = strtoupper($m[2] ?? '') ?: strtoupper(substr(trim((string)$ref), 0, 1));

        $negative = ($axis === 'lat' && $hemisphere === 'S')
            || ($axis === 'lng' && $hemisphere === 'W');

        return $negative ? -abs($degrees) : abs($degrees);
    }

    /**
     * Returns a properly escaped string that may be used safely in an SQL statement.
     * @param string $string string to be escaped
     * @return string escaped string
     */
    protected function escapeString(string $string): string
    {
        // sqlite_escape_string is not supported in php 5.4 anymore
        return SQLite3::escapeString($string);
    }

    /**
     * Insert or replace XMP data into the database.
     * Inserts Adobe Lightroom XMP crop information into the table Xmp.
     * @param int $imgId image id
     * @param array $exifData
     * @return bool
     */
    public function upsertXmp(int $imgId, array $exifData): bool
    {
        $sql = 'INSERT OR REPLACE INTO Xmp (ImgId, CropTop, CropLeft, CropBottom, CropRight, CropAngle, SyncDate) 
            VALUES (:imgId, :cropTop, :cropLeft, :cropBottom, :cropRight, :cropAngle, CURRENT_TIMESTAMP)';
        $stmt = $this->sqlite->prepare($sql);
        $stmt->bindParam(':imgId', $imgId);
        $stmt->bindParam(':cropTop', $exifData['CropTop']);
        $stmt->bindParam(':cropLeft', $exifData['CropLeft']);
        $stmt->bindParam(':cropBottom', $exifData['CropBottom']);
        $stmt->bindParam(':cropRight', $exifData['CropRight']);
        $stmt->bindParam(':cropAngle', $exifData['CropAngle']);

        return $stmt->execute();
    }

    /**
     * Commit transaction and set flag to false.
     * @return bool
     */
    public function commit(): bool
    {
        $this->hasActiveTransaction = false;

        return $this->sqlite->commit();
    }

    /**
     * Returns the column names of the Images table.
     * @return array
     */
    private function getImageColumns(): array
    {
        $stmt = $this->sqlite->query('PRAGMA table_info(Images)');
        $cols = [];
        foreach ($stmt->fetchAll() as $row) {
            $cols[] = $row['name'];
        }

        return $cols;
    }

    /**
     * Validates and normalizes image form data submitted as JSON.
     * Returns null if it does not resemble a form data document.
     * @param array|null $doc
     * @return array|null
     */
    public function normalizeDoc(?array $doc): ?array
    {
        if (!is_array($doc) || !isset($doc['Image']) || !is_array($doc['Image'])) {
            return null;
        }

        return [
            'Image' => $doc['Image'],
            'Themes' => $doc['Themes'] ?? [],
            'Keywords' => $doc['Keywords'] ?? [],
            'ScientificNames' => $doc['ScientificNames'] ?? [],
            'Locations' => $doc['Locations'] ?? ['CountryId' => '', 'items' => []]
        ];
    }

    /**
     * Update image data.
     * Updates the Images row and the related themes, keywords, scientific names and locations
     * from the form data document in one transaction and returns the applied data.
     * @param int $imgId image id
     * @param array $doc form data (see loadImage())
     * @return array|null applied data or null if the image does not exist
     */
    public function updateAll(int $imgId, array $doc): ?array
    {
        // TODO: more generic update
        $this->beginTransaction();
        // update images
        $image = $doc['Image'];
        $allowedCols = $this->getImageColumns();
        $count = 0;
        $sql = 'UPDATE Images SET';
        $params = [];
        // columns the form only displays: the backend manages these
        $readOnlyCols = ['Id', 'ImgFolder', 'ImgName', 'DateAdded', 'LastChange'];
        foreach ($image as $col => $val) {
            if (!in_array($col, $allowedCols, true) || in_array($col, $readOnlyCols, true)) {
                continue;
            }
            $sql .= " $col = :Val$count,";
            if ($col !== 'ImgDateManual' && str_contains($col, 'Date')) {
                if (is_string($val) && $val !== '' && ($time = strtotime($val)) !== false) {
                    $params[":Val$count"] = $time;
                } else {
                    $params[":Val$count"] = $val;
                }
            } else {
                $params[":Val$count"] = $val;
            }
            $count++;
        }
        $sql .= ' LastChange = '.time().', LicenseId = 2 WHERE Id = :imgId';
        $stmt = $this->sqlite->prepare($sql);
        foreach ($params as $key => $val) {
            $stmt->bindValue($key, $val);
        }
        $stmt->bindValue(':imgId', $imgId);
        $stmt->execute();
        // update images_keywords
        $sql = 'DELETE FROM Images_Keywords WHERE ImgId = :imgId';   // Delete all first -> add current keywords back. User might have deleted keyword, which would not be transmitted
        $stmt = $this->sqlite->prepare($sql);
        $stmt->bindParam(':imgId', $imgId);
        $stmt->execute();
        $sql1 = 'INSERT INTO Images_Keywords (ImgId, KeywordId) VALUES (:imgId, :keywordId)';
        $stmt1 = $this->sqlite->prepare($sql1);
        $sql2 = 'INSERT INTO Keywords (Id, NameDe) VALUES (NULL, :NameDe)';
        $stmt2 = $this->sqlite->prepare($sql2);
        $sql3 = 'SELECT KeywordId FROM Images_Keywords WHERE ImgId = :imgId AND KeywordId = :keywordId';
        $stmt3 = $this->sqlite->prepare($sql3);
        $sql4 = 'SELECT Id FROM Keywords WHERE NameDe = :NameDe';
        $stmt4 = $this->sqlite->prepare($sql4);
        foreach ($doc['Keywords'] as $keyword) {
            $keywordId = $keyword['Id'] ?? '';
            $keywordName = $keyword['NameDe'] ?? '';
            // 1. Insert into keyword table first if new keyword, e.g. no id. and
            // use (returned) id for table Images_Keywords.
            // Note: It's possible that there is no id posted, but keyword is already in db -> check name first
            if ($keywordId === '' || $keywordId === null || $keywordId === 'null') { // new?
                $stmt4->bindParam(':NameDe', $keywordName);
                $stmt4->execute();
                if ($row = $stmt4->fetch()) {
                    $keywordId = $row['Id'];
                } else {
                    $stmt2->bindParam(':NameDe', $keywordName);
                    $stmt2->execute();
                    $keywordId = $this->sqlite->lastInsertId();
                }
                $stmt4->closeCursor();
            }
            // 2. Check if keyword was not inserted previously
            // because user might have the same keyword twice in the div-list.
            $stmt3->bindValue(':imgId', $imgId);
            $stmt3->bindValue(':keywordId', $keywordId);
            $stmt3->execute();
            // 3. Insert keyword id into table Images_Keywords
            if (!$stmt3->fetch()) {
                $stmt3->closeCursor();
                $stmt1->bindValue(':imgId', $imgId);
                $stmt1->bindValue(':keywordId', $keywordId);
                $stmt1->execute();
            } else {
                $stmt3->closeCursor();
            }
        }
        // update images_themes
        $sql = 'DELETE FROM Images_Themes WHERE ImgId = :imgId';
        $stmt = $this->sqlite->prepare($sql);
        $stmt->bindParam(':imgId', $imgId);
        $stmt->execute();
        $sql = 'INSERT INTO Images_Themes (ImgId, ThemeId) VALUES (:imgId, :themeId)';
        $stmt = $this->sqlite->prepare($sql);
        $stmt->bindParam(':imgId', $imgId);
        $stmt->bindParam(':themeId', $themeId);
        foreach ($doc['Themes'] as $theme) {
            $themeId = $theme['Id'];
            $stmt->execute();
        }
        // update Images_ScientificNames. Note: not every image has a species.
        $sql = 'DELETE FROM Images_ScientificNames WHERE ImgId = :imgId';
        $stmt = $this->sqlite->prepare($sql);
        $stmt->bindParam(':imgId', $imgId);
        $stmt->execute();
        $sql = 'INSERT INTO Images_ScientificNames (ImgId, ScientificNameId, SexId) VALUES (:imgId, :speciesId, :sexId)';
        $stmt = $this->sqlite->prepare($sql);
        $stmt->bindParam(':imgId', $imgId);
        $stmt->bindParam(':speciesId', $speciesId);
        $stmt->bindParam(':sexId', $sexId);
        $seenSpecies = [];
        foreach ($doc['ScientificNames'] as $species) {
            $speciesId = $species['Id'] ?? '';
            $sexId = $species['SexId'] ?? '';
            // skip empty rows and duplicates (unique key ImgId + ScientificNameId)
            if ($speciesId === '' || $speciesId === null || isset($seenSpecies[$speciesId])) {
                continue;
            }
            $seenSpecies[$speciesId] = true;
            $stmt->execute();
        }
        // update locations
        // An image can have several locations. A location name can occur once per country
        // -> enables filtering locations by country
        $sql = 'DELETE FROM Images_Locations WHERE ImgId = :imgId';   // always remove first before setting new locs, maybe user simply wants to remove locs
        $stmt = $this->sqlite->prepare($sql);
        $stmt->bindParam(':imgId', $imgId);
        $stmt->execute();
        $locations = $doc['Locations'];
        $countryId = $locations['CountryId'] ?? '';
        $locationId = '';
        foreach ($locations['items'] ?? [] as $location) {
            $locationId = $location['Id'] ?? '';
            // 1. Check if location name is already in table locations, if not, insert it.
            // Use (returned) id for table Images_Locations and Locations_Countries.
            if ($locationId === '' || $locationId === null || $locationId === 'null') { // new? location from map or input field
                $name = $location['Name'] ?? '';
                $sql = 'SELECT Id FROM Locations l
						INNER JOIN Locations_Countries lc ON lc.LocationId = l.Id
						WHERE Name = :name AND CountryId = :countryId';
                $stmt = $this->sqlite->prepare($sql);
                $stmt->bindParam(':name', $name);
                $stmt->bindParam(':countryId', $countryId);
                $stmt->execute();
                if ($row = $stmt->fetch()) {
                    $locationId = $row['Id'];
                } else {
                    $sql = 'INSERT INTO Locations (Id, Name) VALUES (NULL, :name)';
                    $stmt = $this->sqlite->prepare($sql);
                    $stmt->bindParam(':name', $name);
                    $stmt->execute();
                    $locationId = $this->sqlite->lastInsertId();
                    $sql = 'INSERT INTO Locations_Countries (LocationId, CountryId) VALUES (:locationId, :countryId)';
                    $stmt = $this->sqlite->prepare($sql);
                    $stmt->bindParam(':locationId', $locationId);
                    $stmt->bindParam(':countryId', $countryId);
                    $stmt->execute();
                }
            }
            // 2. Check if location was not inserted previously into Images_Locations,
            // because user might have the same location twice in the list.
            $sql = 'SELECT LocationId FROM Images_Locations WHERE ImgId = :imgId AND LocationId = :locationId';
            $stmt = $this->sqlite->prepare($sql);
            $stmt->bindParam(':imgId', $imgId);
            $stmt->bindParam(':locationId', $locationId);
            $stmt->execute();
            // 3. Insert location into table Images_Locations
            if (!$row = $stmt->fetch()) {
                $sql = 'INSERT INTO Images_Locations (ImgId, LocationId) VALUES (:imgId, :locationId)';
                $stmt = $this->sqlite->prepare($sql);
                $stmt->bindParam(':imgId', $imgId);
                $stmt->bindParam(':locationId', $locationId);
                $stmt->execute();
            }
        }
        if (!$this->commit()) {
            $this->rollback();

            return null;
        }

        return $this->loadImage($imgId);
    }

    /**
     * Rollback transaction and set flag to false.
     * @return bool
     */
    public function rollback(): bool
    {
        $this->hasActiveTransaction = false;

        return $this->sqlite->rollback();
    }

    /**
     * Deletes an image record and all its related records. Also deletes the image file if requested.
     * @param int $imgId image id
     * @param bool $deleteFile also delete the image file (only the jpg)
     * @return bool
     */
    public function deleteImage(int $imgId, bool $deleteFile = false): bool
    {
        if (!$this->getImageSrc($imgId)) {
            return false;
        }
        if ($deleteFile) {
            $imgSrc = $this->getImageSrc($imgId);
            $file = $_SERVER['DOCUMENT_ROOT'].$this->getPath('Img').'/'.$imgSrc;
            if (is_file($file)) {
                unlink($file);
            }
        }
        $this->beginTransaction();
        $sql = 'DELETE FROM Images WHERE Id = :imgId';
        $stmt = $this->sqlite->prepare($sql);
        $stmt->bindParam(':imgId', $imgId);
        $stmt->execute();
        $sql = 'DELETE FROM Exif WHERE ImgId = :imgId';
        $stmt = $this->sqlite->prepare($sql);
        $stmt->bindParam(':imgId', $imgId);
        $stmt->execute();
        $sql = 'DELETE FROM Xmp WHERE ImgId = :imgId';
        $stmt = $this->sqlite->prepare($sql);
        $stmt->bindParam(':imgId', $imgId);
        $stmt->execute();
        $sql = 'DELETE FROM Images_ScientificNames WHERE ImgId = :imgId';
        $stmt = $this->sqlite->prepare($sql);
        $stmt->bindParam(':imgId', $imgId);
        $stmt->execute();
        $sql = 'DELETE FROM Images_Keywords WHERE ImgId = :imgId';
        $stmt = $this->sqlite->prepare($sql);
        $stmt->bindParam(':imgId', $imgId);
        $stmt->execute();
        $sql = 'DELETE FROM Images_Themes WHERE ImgId = :imgId';
        $stmt = $this->sqlite->prepare($sql);
        $stmt->bindParam(':imgId', $imgId);
        $stmt->execute();
        $sql = 'DELETE FROM Images_Locations WHERE ImgId = :imgId';
        $stmt = $this->sqlite->prepare($sql);
        $stmt->bindParam(':imgId', $imgId);
        $stmt->execute();
        if (!$this->commit()) {
            $this->rollback();

            return false;
        }

        return true;
    }

    /**
     * Returns the image name and folder.
     * @param int $imgId image id
     * @return string|null null if the image does not exist
     */
    public function getImageSrc($imgId): ?string
    {
        $sql = 'SELECT ImgFolder, ImgName FROM Images WHERE Id = :imgId';
        $stmt = $this->sqlite->prepare($sql);
        $stmt->bindParam(':imgId', $imgId);
        $stmt->execute();
        $row = $stmt->fetch();

        return $row ? $row['ImgFolder'].'/'.$row['ImgName'] : null;
    }

    /**
     * Location list, optionally filtered by country.
     * @param string|null $countryId
     * @return array
     */
    public function loadLocations(?string $countryId): array
    {
        $sql = 'SELECT L.Id, L.Name LocName FROM Locations L';
        if ($countryId !== null && $countryId !== '') {
            $sql .= ' LEFT JOIN Locations_Countries LC ON L.Id = LC.LocationId WHERE CountryId = :countryId';
        }
        $sql .= ' ORDER BY Name ASC';
        $stmt = $this->sqlite->prepare($sql);
        if ($countryId !== null && $countryId !== '') {
            $stmt->bindParam(':countryId', $countryId);
        }
        $stmt->execute();
        $arr = [];
        foreach ($stmt->fetchAll() as $row) {
            $arr[] = ['Id' => (int)$row['Id'], 'Name' => $row['LocName']];
        }

        return $arr;
    }

    /**
     * Keyword list, filtered by German name.
     * @param string $query
     * @param int $limit
     * @param int $offset
     * @return array
     */
    public function loadKeywords(string $query, int $limit = 50, int $offset = 0): array
    {
        $sql = "SELECT Id, NameDe FROM Keywords WHERE NameDe LIKE '%'||:query||'%' ORDER BY NameDe ASC LIMIT :limit OFFSET :offset";
        $stmt = $this->sqlite->prepare($sql);
        $stmt->bindParam(':query', $query);
        $stmt->bindParam(':limit', $limit, PDO::PARAM_INT);
        $stmt->bindParam(':offset', $offset, PDO::PARAM_INT);
        $stmt->execute();

        return $stmt->fetchAll();
    }

    /**
     * Scientific name (species) list, filtered by the given name column.
     * @param string $query
     * @param string $colName NameDe, NameEn or NameLa
     * @param int $limit
     * @param int $offset
     * @return array
     */
    public function loadSpecies(string $query, string $colName = 'NameDe', int $limit = 50, int $offset = 0): array
    {
        if (preg_match('/^(NameDe|NameEn|NameLa)$/', $colName) !== 1) {
            $colName = 'NameDe';
        }
        $sql = "SELECT Id, NameDe, NameEn, NameLa, ThemeId FROM ScientificNames WHERE $colName LIKE '%'||:query||'%' ORDER BY $colName ASC LIMIT :limit OFFSET :offset";
        $stmt = $this->sqlite->prepare($sql);
        $stmt->bindParam(':query', $query);
        $stmt->bindParam(':limit', $limit, PDO::PARAM_INT);
        $stmt->bindParam(':offset', $offset, PDO::PARAM_INT);
        $stmt->execute();

        return $stmt->fetchAll();
    }

    /**
     * Adds a SQL GROUP_CONCAT function
     * Method used in the SQLite createAggregate function to implement SQL GROUP_CONCAT
     * which is not supported by PDO.
     * @param string|null $context
     * @param int $rowId
     * @param string|null $string $string
     * @param bool $unique [$Unique]
     * @param string $separator [$Separator]
     * @return string|null
     */
    public function groupConcatStep(?string $context, int $rowId, ?string $string, bool $unique = false, string $separator = ', '): ?string
    {
        // If there is no value to concatenate (e.g. an image has no keywords), just return the existing context
        if ($string === null) {
            return $context;
        }

        $result = $string;

        if ($context !== null) {
            if ($unique && str_contains($context, $string)) {
                $result = $context;
            } else {
                $result = $context.$separator.$string;
            }
        }

        return $result;
    }

    public function groupConcatFinalize($Context): mixed
    {
        return $Context;
    }

    /**
     * Adds the PHP strtotime function to PDO SQLite.
     * @param string $Context
     * @return string|null
     */
    public function strToTime(string $Context): ?string
    {
        if (strlen($Context) > 4) {
            return strtotime($Context);
        }

        if (preg_match('/\d{4}/', $Context)) {
            return strtotime($Context.'-01-01');
        }

        return null;
    }
}