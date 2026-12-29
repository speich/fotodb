<?php
// CLI probe: emulate HTTP for dbfunctions
$_SERVER['REQUEST_METHOD'] = $argv[1] ?? 'GET';
$_SERVER['PATH_INFO'] = $argv[2] ?? '/';
$_SERVER['SERVER_PROTOCOL'] = 'HTTP/1.1';
parse_str($argv[3] ?? '', $_GET);
include __DIR__.'/dbfunctions.php';
