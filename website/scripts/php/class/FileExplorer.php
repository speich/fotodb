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
	public function GetTopDir(): string
    {
		return $this->topDir;
	}

	public function CheckTopDirOutside($path): bool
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
	 *      [Current] => dbprivate/images/us002/
	 *   )
	 *   [1] => Array (
	 *      [Path] => /dbprivate/images
	 *      [Type] => Dir
	 *      [Name] => ..
	 *      [Size] => 0.00kb
	 *   )
	 *   [2] => Array (
	 *      [Path] => /dbprivate/images/us002/
	 *      [Type] => File
	 *      [Name] => us002-092.jpg
	 *      [Size] => 69.01kb
	 *      [PathDbImg] => us002/
	 *      [DbImg] => us002/us002-092.jpg
	 *   )
	 * ...
	 * @param string $path
	 * @return array
	 */
	public function readDirWeb($path) {
		// TODO: make this safe for live web (is the use of strlen ok?)
		// argument $Path with trailing slash but no leading slash
		$ParentDir = substr($path, 0, strrpos(rtrim($path, '/'), '/') + 1);
		$filePath = $_SERVER['DOCUMENT_ROOT'].$path;
		
		$arrFile = [];
		$arrRemove = ['.'];
        if ($this->CheckTopDirOutside($path)) {
            // parent directory link, do not display if already in TopDir
            $arrRemove[] = '..';
        }
		if (!is_dir($filePath)) {
			return [];
		}
		$files = scandir($filePath, SCANDIR_SORT_ASCENDING);
        $files = array_diff($files, $arrRemove);
		if ($files) {
			$arrFile[0]['Current'] = $path;
			foreach ($files as $file) {
				if ($file === '..') {
					$arrFile[$file]['Path'] = $ParentDir;
				}
				else {
					$arrFile[$file]['Path'] = $path;
				}
				$arrFile[$file]['Type'] = ucfirst(filetype($filePath.$file));
				$arrFile[$file]['Name'] = $file;
				$arrFile[$file]['Size'] = number_format(filesize($filePath.$file) / 1000, 2, ".", "'")."kb";
                $ext = pathinfo($file, PATHINFO_EXTENSION);
				if ($arrFile[$file]['Type'] === 'File' && in_array($ext, self::$validExtensions, true)) {
					$arrFile[$file]['PathDbImg'] = ltrim(str_replace($this->db->getPath('Img'), '', $path), '/');
					$arrFile[$file]['DbImg'] = ltrim(str_replace($this->db->getPath('Img'), '', $path).$file, '/');
				}
			}
		}
		else {
			// do not echo anything here, the output would end up in the JSON response; the caller handles the empty result
		}

		return $arrFile;
	}

    /**
     * Returns the directory listing and image states as plain data for JSON output.
     * Each entry: {Name, Type: File|Dir, Path, Size, img: {Id|null, ImgTitle}, state: done|open|missing}
     * @param array $arrFile a readDirWeb() result (first entry holds Current)
     * @param string|null $Type File or Image (only File states are computed; kept for compatibility)
     * @param int|string|null $Filter bit 1: hide done, bit 2: hide open
     * @return array
     */
    public function toArray(array $arrFile, $Type = null, $Filter = null): array
    {
        if (!count($arrFile)) {
            return ['Current' => '', 'Items' => []];
        }
        $current = $arrFile[0]['Current'];
        $folderPrefix = $this->db->getPath('Img');
        $Folder = trim(str_replace($folderPrefix, '', $current), '/');
        $arrDbImg = $this->getDbData($Folder);
        $items = [];
        array_shift($arrFile);
        foreach ($arrFile as $File) {
            if ($File['Type'] === 'Dir') {
                $items[] = [
                    'Name' => $File['Name'],
                    'Type' => 'Dir',
                    'Path' => $File['Path'],
                    'Size' => $File['Size'],
                    'img' => ['Id' => null, 'ImgTitle' => ''],
                    'state' => 'open'
                ];
                continue;
            }
            $dbImg = $File['DbImg'] ?? null;
            $inDb = $dbImg !== null && array_key_exists($dbImg, $arrDbImg);
            if ($Filter == 1 && $inDb) {
                continue;
            }
            if ($Filter == 2 && !$inDb) {
                continue;
            }
            $imgData = $inDb ? $arrDbImg[$dbImg] : null;
            if ($inDb) {
                unset($arrDbImg[$dbImg]);
            }
            $items[] = [
                'Name' => $File['Name'],
                'Type' => 'File',
                'Path' => $File['Path'],
                'Size' => $File['Size'],
                'DbImg' => $dbImg,
                'img' => [
                    'Id' => $inDb ? (int)$imgData['Id'] : null,
                    'ImgTitle' => $inDb ? (string)$imgData['ImgTitle'] : ''
                ],
                'state' => $inDb ? 'done' : 'open'
            ];
        }
        // remaining db records have no file on disk -> missing
        foreach ($arrDbImg as $img) {
            if ($Filter == 2) {
                continue;
            }
            $items[] = [
                'Name' => basename($img['Img']),
                'Type' => 'File',
                'Path' => $current,
                'Size' => '',
                'DbImg' => $img['Img'],
                'img' => ['Id' => (int)$img['Id'], 'ImgTitle' => (string)$img['ImgTitle']],
                'state' => 'missing'
            ];
        }

        return ['Current' => $current, 'Items' => $items];
    }

    /**
     * Render file array as html
     * @param array $arrFile
     * @param null $Type
     * @param null $Filter
     */
    public function render($arrFile, $Type = NULL, $Filter = NULL) {
		// get image data (Id, Img, ImgTitle) from database and compare it with file data to
		// see if image is unprocessed or already done and to add additional data
        $folderPrefix = $this->db->getPath('Img');
		$Folder = trim(str_replace($folderPrefix, '', $arrFile[0]['Current']), '/');
		$arrDbImg = $this->getDbData($Folder);

		// File explorer
		if ($Type === 'File') {
			echo '<div class="FileExplorer">';
			echo '<br><span style="font-size: 80%">'.$arrFile[0]['Current'].'</span>';
			array_shift($arrFile);	// remove entry current
			echo '<table>';
			foreach ($arrFile as $File) {
				if ($File['Type'] === 'Dir') {
					echo '<tr class="dir">';
					echo '<td><a href="'.$File['Path'].($File['Name'] === '..' ? '' : $File['Name'].'/').'"><img style="width: inherit !important" src="'.$this->db->getPath('WebRoot').'dbprivate/layout/images/folder.gif"/>'.$File['Name'].'</a></td>';
					echo '<td></td>';
					echo "</tr>\n";
				}
				else {
					if ($Filter == 1 && array_key_exists($File['Img'], $arrDbImg)) {
						continue;
					}
					if ($Filter == 2 && !array_key_exists($File['Img'], $arrDbImg)) {
						continue;
					}
					echo '<tr>';
					echo '<td';
					if (array_key_exists($File['DbImg'], $arrDbImg)) {
						// image file is already in db
						echo ' class="MarkDone"';
						// remove from array -> remaining items are not in file system
		//				unset($arrDbImg[$File['DbImg']]);
					}
					else {
						echo ' class="MarkOpen"';
					}
					echo '><img src="'.$File['Path'].$File['Name'].'"';
					if (array_key_exists($File['DbImg'], $arrDbImg)) {
						echo ' id="'.$arrDbImg[$File['DbImg']]['Id'].'"';
					}
					echo '/></td>';
					echo '<td>';
					echo (array_key_exists($File['DbImg'], $arrDbImg) && $arrDbImg[$File['DbImg']]['ImgTitle'] != '' ? $arrDbImg[$File['DbImg']]['ImgTitle'].'<br/>' : '');
					echo $File['Name'].'<br/>';
					echo $File['Size'];
					echo array_key_exists($File['DbImg'], $arrDbImg) ? '<br/>ID '.$arrDbImg[$File['DbImg']]['Id'] : '';
					echo '</td>';
					echo '</tr>';

					if (array_key_exists($File['DbImg'], $arrDbImg)) {
						// remove from array -> remaining items are not in file system
						unset($arrDbImg[$File['DbImg']]);
					}
				}
			}
			// loop through remaining records and mark them as missing
			foreach ($arrDbImg as $img) {
				echo '<tr class="File">';
				echo '<td class="MarkMissing"><img src="../dbprivate/layout/images/missing.gif" id="'.$img['Id'].'"></td>';
				echo '<td style="text-align: right;">';
				echo $img['ImgTitle'] != '' ? $img['ImgTitle'].'<br/>' : '';
				echo $img['Img'].'<br/>';
				echo 'ID '.$img['Id'].'</td>';
				echo '</tr>';
			}
			echo '</table></div>';
		}

		// Image Explorer
		else if ($Type === 'Image') {
			echo '<div class="ImgExplorer"><span style="font-size: 80%">'.$arrFile[0]['Current'].'</span>';
			array_shift($arrFile);
			foreach ($arrFile as $File) {
				if ($File['Type'] === 'Dir') {
					//			echo '<a href="'.$File['Path'].($File['Name'] == '..' ? '' : $File['Name']).'/"><img style="width: inherit !important" src="'.$this->GetPath('WebRoot').'layout/images/folder.gif"/>'.$File['Name'].'</a><br/>';
				}
				else {
					if ($Filter == 1 && array_key_exists($File['Img'], $arrDbImg)) {
						continue;
					}
					if ($Filter == 2 && !array_key_exists($File['Img'], $arrDbImg)) {
						continue;
					}
					echo '<div'.(array_key_exists($File['Img'], $arrDbImg) ? ' class="Done"' : ' class="NotDone"').'>';
					echo '<img src="'.$File['Path'].$File['Name'].'"';
					echo (array_key_exists($File['Img'], $arrDbImg) ? 'id="'.$arrDbImg[$File['Img']].'"' : '').'/><br/>';
					echo $File['Name'].' '.$File['Size'];
					echo '</div>';
				}
			}
			echo '</div>';
		}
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
		$stmt = $this->db->db->prepare($sql);
		$folder = trim($folder, '/');
		$stmt->bindParam(':Folder', $folder);
		$stmt->execute();
		while ($row = $stmt->fetch(PDO::FETCH_ASSOC)) {
			$arr[$row['Img']] = $row; // e.g. $row['Img'] = 'us002/us002-001.jpg'
		}

		return $arr;
	}
}