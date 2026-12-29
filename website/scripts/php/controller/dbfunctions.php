<?php
// TODO: this code should only be available to authenticated users (->PHP)
//  especially the delete function!!!!
// TODO: check all input before storing in db
use FastRoute\Dispatcher;
use FastRoute\RouteCollector;
use Pdo\Sqlite;
use PhotoDatabase\Database\Exporter;
use PhotoDatabase\Search\ImagesIndexer;
use PhotoDatabase\Search\ImagesSearch;
use PhotoDatabase\Search\KeywordsIndexer;
use PhotoDatabase\Search\SqlImagesSource;
use PhotoDatabase\Search\SqlKeywordsSource;
use WebsiteTemplate\Controller;
use WebsiteTemplate\Error;
use WebsiteTemplate\Header;


require_once __DIR__.'/../inc_script.php';

$header = new Header();
$header->setContentType('json');
$err = new Error();
$ctrl = new Controller($header, $err);
$data = $ctrl->getDataAsObject();
$data = $data ?? new stdClass();
$resources = $ctrl->getResource();
$method = $ctrl->getMethod();
$response = null;

set_time_limit(0);

/**
 * Reads the request body as JSON and returns it as an associative array.
 * Returns null if the body is empty or not valid JSON.
 * @return array|null
 */
function jsonBody(): ?array
{
    $body = file_get_contents('php://input');
    if ($body === false || trim($body) === '') {
        return null;
    }
    $decoded = json_decode($body, true);

    return is_array($decoded) ? $decoded : null;
}

/**
 * Reads an integer query parameter.
 * @param string $name
 * @param int $default
 * @return int
 */
function intQuery(string $name, int $default = 0): int
{
    return (isset($_GET[$name]) && preg_match('/^[0-9]+$/', (string)$_GET[$name]) === 1) ? (int)$_GET[$name] : $default;
}

/**
 * Reads a string query parameter.
 * @param string $name
 * @param string $default
 * @return string
 */
function strQuery(string $name, string $default = ''): string
{
    return (isset($_GET[$name]) && is_string($_GET[$name])) ? $_GET[$name] : $default;
}

$dispatcher = FastRoute\simpleDispatcher(function (RouteCollector $r) {
    $r->addRoute('GET', '/images', 'searchImages');
    $r->addRoute('POST', '/images', 'insertImage');
    $r->addRoute('GET', '/images/{id:\d+}', 'loadImage');
    $r->addRoute('PUT', '/images/{id:\d+}', 'updateImage');
    $r->addRoute('DELETE', '/images/{id:\d+}', 'deleteImage');
    $r->addRoute('PUT', '/images/{id:\d+}/exif', 'updateExif');
    $r->addRoute('GET', '/locations', 'loadLocations');
    $r->addRoute('GET', '/keywords', 'loadKeywords');
    $r->addRoute('GET', '/species', 'loadSpecies');
    $r->addRoute('GET', '/publish', 'publish');
});

$uri = $resources === null ? '/' : '/'.implode('/', $resources);
$route = $dispatcher->dispatch($method, $uri);

switch ($route[0]) {
    case Dispatcher::NOT_FOUND:
        $ctrl->notFound = true;
        break;

    case Dispatcher::METHOD_NOT_ALLOWED:
        header($ctrl->getProtocol().' 405 Method Not Allowed');
        header('Allow: '.implode(', ', $route[1]));
        // printHeader() would overwrite the status code with 200/201/404, so send headers manually
        header('Content-Type: '.$header->getContentType().'; '.$header->getCharset());
        echo json_encode(['error' => 'method not allowed']);
        exit;

    case Dispatcher::FOUND:
        $handler = $route[1];
        $params = $route[2];
        switch ($handler) {
            case 'insertImage':
                // insert new image, apply form data and return the applied document
                $body = jsonBody();
                $doc = $db->normalizeDoc($body['doc'] ?? null);
                if (!is_string($body['src'] ?? null) || $doc === null) {
                    $ctrl->notFound = true;
                    break;
                }
                $imgId = $db->insertImage($body['src']);
                if ($imgId !== null) {
                    $response = $db->updateAll($imgId, $doc);
                }
                if ($response === null) {
                    $ctrl->notFound = true;
                }
                break;

            case 'loadImage':
                $response = $db->loadImage((int)$params['id']);
                if ($response === null) {
                    $ctrl->notFound = true;
                }
                break;

            case 'updateImage':
                $doc = $db->normalizeDoc(jsonBody());
                if ($doc === null) {
                    $ctrl->notFound = true;
                    break;
                }
                $response = $db->updateAll((int)$params['id'], $doc);
                if ($response === null) {
                    $ctrl->notFound = true;
                }
                break;

            case 'deleteImage':
                $deleteFile = strQuery('file') === '1' || strQuery('file') === 'true';
                $ok = $db->deleteImage((int)$params['id'], $deleteFile);
                if (!$ok) {
                    $ctrl->notFound = true;
                    break;
                }
                $response = ['deleted' => (int)$params['id'], 'file' => $deleteFile];
                break;

            case 'updateExif':
                // insert or update exif data of image
                $imgImgId = (int)$params['id'];
                $imgSrc = $db->getImageSrc($imgImgId);
                if ($imgSrc === null) {
                    $ctrl->notFound = true;
                    break;
                }
                $exifData = $db->getExif($imgSrc);
                if (!is_array($exifData) || !$db->upsertExif($imgImgId, $exifData)) {
                    $ctrl->notFound = true;
                    break;
                }
                $response = ['updated' => true];
                break;

            case 'loadLocations':
                $response = $db->loadLocations(strQuery('country', ''));
                break;

            case 'loadKeywords':
                $response = $db->loadKeywords(
                    strQuery('q', strQuery('NameDe', '')),
                    intQuery('count', intQuery('limit', 50)),
                    intQuery('start', intQuery('offset', 0))
                );
                break;

            case 'loadSpecies':
                $response = $db->loadSpecies(
                    strQuery('q', strQuery('Val', '')),
                    strQuery('col', strQuery('ColName', 'NameDe')),
                    intQuery('count', intQuery('limit', 50)),
                    intQuery('start', intQuery('offset', 0))
                );
                break;

            case 'searchImages':
                // TODO: search is not implemented yet, index lives in targetDatabase
                $response = ['items' => []];
                break;

            case 'publish':
                $imgFolder = strQuery('folder', '');
                $output = '';
                $output .= 'exporting database...<br>';
                $exporter = new Exporter($config);
                $dbPub = $exporter->connect();

                // update search indexes in the source before publishing it so it will be also copied to target database
                $sql = new SqlKeywordsSource();
                $indexer = new KeywordsIndexer($dbPub, $sql);
                $indexer->init();
                $indexer->populate();
                $output .= 'created keywords index<br>';
                $sql = new SqlImagesSource();
                $indexer = new ImagesIndexer($dbPub, $sql);
                $indexer->init();
                $indexer->populate();
                $output .= 'created image search index<br>';
                // copy database to target and remove private records
                try {
                    if ($imgFolder === '') {
                        $exporter->publish();
                    }
                    else {
                        $output .= 'republishing folder '.$imgFolder.'...<br>';
                        $exporter->republish($imgFolder);
                    }
                    $output .= 'db copy successful<br>';
                } catch (RuntimeException $exception) {
                    $output .= 'Error exporting database:<br>';
                    $output .= $exception->getMessage();
                }


                $output .= 'done';
                $header->setContentType('html');
                $response = $output;
                break;
        }
}

$ctrl->printHeader();
if ($response !== null) {
    $ctrl->printBody(is_string($response) ? $response : json_encode($response));
} else {
    $ctrl->printBody(null);
}
