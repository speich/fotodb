<?php
namespace PhotoDatabase;

use PDO;
use PhotoDatabase\Database\Database;


/**
 * File Explorer Class
 *
 */
class FileExplorer {
	private string $topDir = '';
    /**
     * @var Database
     */
    private Database $db; // top level directory. Do not allow going outside it unless explicitly set.


    public static array $validExtensions = ['jpg', 'png', 'webp'];

    /**
     * Initializes the Explorer class.
     *
     * @constructor
     * @param Database $db
     */
	public function __construct(Database $db) {
        $this->db = $db;
    }

    /**
     * TopDir is the topmost website directory a user can browse to. For security reasons
     * a user cannot go outside the webroot.
     * @param string $Dir
     */
	public function setTopDir(string $Dir): void
    {
		// TODO: check if absolute path from webroot.
		$this->topDir = trim($Dir, DIRECTORY_SEPARATOR);
	}

	/**
	 * Return the absolute folder path where images are stored.
	 * @return string
	 */
	public function getTopDir(): string
    {
		return $this->topDir;
	}

	public function checkTopDirOutside($path): bool
    {
	    // TODO: find a way to check if we are in or above top dir
        $topSegments = explode(DIRECTORY_SEPARATOR, $this->topDir);
        $pathSegments = explode(DIRECTORY_SEPARATOR, $path);
        // TODO: use SPL FilesystemIterator FilsystemInfo
        if (trim($path, DIRECTORY_SEPARATOR) === trim($this->topDir, DIRECTORY_SEPARATOR)) {
            $outside = true;
        }
        else {
             $outside = false;
        }

	    return $outside;
    }

	/**
	 * Reads a directory and returns an 2-dim array with information about the containing image files.
	 *
	 * For reading web directories all paths have to be provided as absolute paths, because
	 * this method can not know from where it has been called ($_SERVER['HTTP_REFERER'] is not
	 * reliable). $Path is expected to be an absolute path,
	 * but without webroot.
	 * User is limited to folder TopDir in webroot.
	 *   [0] => Array (
	 *      [current] => dbprivate/images/us002/
	 *   )
	 *   [1] => Array (
	 *      [path] => /dbprivate/images
	 *      [type] => Dir
	 *      [name] => ..
	 *      [size] => 0.00kb
	 *   )
	 *   [2] => Array (
	 *      [path] => /dbprivate/images/us002/
	 *      [type] => File
	 *      [name] => us002-092.jpg
	 *      [size] => 69.01kb
	 *      [pathDbImg] => us002/
	 *      [dbImg] => us002/us002-092.jpg
	 *   )
	 * ...
	 * @param string $path
	 * @return array
	 */
	public function readDirWeb($path) {
		// TODO: make this safe for live web (is the use of strlen ok?)
		// argument $Path with trailing slash but no leading slash
		$parentDir = substr($path, 0, strrpos(rtrim($path, '/'), '/') + 1);
		$filePath = $_SERVER['DOCUMENT_ROOT'].$path;
		
		$arrFile = [];
		$arrRemove = ['.'];
		if ($this->checkTopDirOutside($path)) {
			// parent directory link, do not display if already in TopDir
			$arrRemove[] = '..';
		}
		if (!is_dir($filePath)) {
			return [];
		}
		$files = scandir($filePath, SCANDIR_SORT_ASCENDING);
		$files = array_diff($files, $arrRemove);
		if ($files) {
			$arrFile[0]['current'] = $path;
			$imgPath = str_replace($this->db->getPath('Img'), '', $path);
			foreach ($files as $file) {
				$type = ucfirst(filetype($filePath.$file));
				$arrFile[$file] = [
					'path' => $file === '..' ? $parentDir : $path,
					'type' => $type,
					'name' => $file,
					'size' => number_format(filesize($filePath.$file) / 1000, 2, ".", "'")."kb"
				];
				$ext = pathinfo($file, PATHINFO_EXTENSION);
				if ($type === 'File' && in_array($ext, self::$validExtensions, true)) {
					$arrFile[$file]['pathDbImg'] = ltrim($imgPath, '/');
					$arrFile[$file]['dbImg'] = ltrim($imgPath.$file, '/');
				}
			}
		}

		return $arrFile;
	}

	/**
	 * Returns the directory listing and image states as plain data for JSON output.
	 * Each entry: {name, type: File|Dir, path, size, img: {id|null, imgTitle}, state: done|open|missing}
	 * @param array $arrFile a readDirWeb() result (first entry holds current)
	 * @param string|null $Type File or Image (only File states are computed; kept for compatibility)
	 * @param int|string|null $Filter bit 1: hide done, bit 2: hide open
	 * @return array
	 */
	public function toArray(array $arrFile, $Type = null, $Filter = null): array
	{
		if (!count($arrFile)) {
			return ['current' => '', 'items' => []];
		}
		$current = $arrFile[0]['current'];
		$arrDbImg = $this->getDbData($this->toFolder($current));
		$items = [];
		array_shift($arrFile);
		foreach ($arrFile as $File) {
			$item = $this->toItem($File, $arrDbImg, $Filter);
			if ($item !== null) {
				$items[] = $item;
			}
		}
		// remaining db records have no file on disk -> missing
		foreach ($arrDbImg as $img) {
			if ($Filter != 2) {
				$items[] = $this->toMissingItem($img, $current);
			}
		}

		return ['current' => $current, 'items' => $items];
	}

	/**
	 * Strips the image folder prefix and slashes from a directory path.
	 * @param string $current
	 * @return string
	 */
	private function toFolder(string $current): string
	{
		return trim(str_replace($this->db->getPath('Img'), '', $current), '/');
	}

	/**
	 * Converts a readDirWeb() entry to an explorer item.
	 * Returns null when the item is filtered out or holds no file relevant for the listing.
	 * Removes a matching database row from $arrDbImg so it is not reported as missing later.
	 * @param array $File
	 * @param array $arrDbImg database rows by image path, modified in place
	 * @param int|string|null $Filter
	 * @return array|null
	 */
	private function toItem(array $File, array &$arrDbImg, $Filter): ?array
	{
		$item = [
			'name' => $File['name'],
			'type' => $File['type'],
			'path' => $File['path'],
			'size' => $File['size'],
			'img' => ['id' => null, 'imgTitle' => ''],
			'state' => 'open'
		];
		if ($File['type'] === 'Dir') {
			return $item;
		}
		$dbImg = $File['dbImg'] ?? null;
		$inDb = $dbImg !== null && array_key_exists($dbImg, $arrDbImg);
		if (($Filter == 1 && $inDb) || ($Filter == 2 && !$inDb)) {
			return null;
		}
		$item['dbImg'] = $dbImg;
		if ($inDb) {
			$item['img'] = [
				'id' => (int)$arrDbImg[$dbImg]['Id'],
				'imgTitle' => (string)$arrDbImg[$dbImg]['ImgTitle']
			];
			$item['state'] = 'done';
			unset($arrDbImg[$dbImg]);
		}

		return $item;
	}

	/**
	 * Converts a database row without a file on disk to a missing explorer item.
	 * @param array $img row with Id, Img and ImgTitle keys
	 * @param string $current current directory path
	 * @return array
	 */
	private function toMissingItem(array $img, string $current): array
	{
		return [
			'name' => basename($img['Img']),
			'type' => 'File',
			'path' => $current,
			'size' => '',
			'dbImg' => $img['Img'],
			'img' => ['id' => (int)$img['Id'], 'imgTitle' => (string)$img['ImgTitle']],
			'state' => 'missing'
		];
	}

	/**
	 * Return images from database.
	 * Returns a 2-dim array with image paths as keys and an array as value with Id, Img and ImgTitle as keys.
	 * @param string $folder folder to query
	 * @return array 2-dim array
	 */
	private function getDbData($folder) {
		$arr = [];
		$sql = "SELECT Id, ImgFolder||'/'||ImgName Img, ImgTitle FROM Images WHERE ImgFolder = :Folder";
		$stmt = $this->db->sqlite->prepare($sql);
		$folder = trim($folder, '/');
		$stmt->bindParam(':Folder', $folder);
		$stmt->execute();
		while ($row = $stmt->fetch(PDO::FETCH_ASSOC)) {
			$arr[$row['Img']] = $row; // e.g. $row['Img'] = 'us002/us002-001.jpg'
		}

		return $arr;
	}
}