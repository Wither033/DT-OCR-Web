# Verify a release in place, without extracting any members or loading Node.
[CmdletBinding()]
param([Parameter(Mandatory=$true)][string]$Archive)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$path = (Resolve-Path -LiteralPath $Archive).Path
$zip = [System.IO.Compression.ZipFile]::OpenRead($path)
try {
    $items = @{}
    $prefix = $null
    foreach ($entry in $zip.Entries) {
        $name = $entry.FullName
        if ($name -notmatch '^DT-OCR-Web-[0-9.]+/[A-Za-z0-9_./-]+$' -or $name -match '(^|/)\.\.(/|$)|//|/(\.work|node_modules|exports|release)/') {
            throw "Unexpected path in archive $name"
        }
        $split = $name.IndexOf('/') + 1
        $root = $name.Substring(0, $split)
        if (!$prefix) { $prefix = $root }
        if ($prefix -cne $root) { throw 'Multiple roots' }
        $short = $name.Substring($split)
        if ($items.ContainsKey($short)) { throw "Duplicate file $short" }
        $items[$short] = $entry
    }
    $reader = [System.IO.StreamReader]::new($items['SHA256SUMS.txt'].Open())
    $manifest = @{}
    try {
        while ($null -ne ($line = $reader.ReadLine())) {
            if ($line -cnotmatch '^([a-f0-9]{64})  (.+)$') { throw 'Invalid checksum list' }
            $file = $Matches[2]
            if ($manifest.ContainsKey($file)) { throw "Duplicate digest $file" }
            $manifest[$file] = $Matches[1]
        }
    } finally { $reader.Dispose() }
    if ($items.Count -ne ($manifest.Count + 1)) { throw 'Content listing differs from manifest' }
    foreach ($required in @('README.md','LICENSE','NOTICE','web/src/recognizer.mjs','web/index.html','tools/models.mjs','tests/browser-document.mjs','Start-DT-OCR-WebGPU.cmd','Reuse-DT-OCR.cmd','tools/runtime-sha256.txt','web/src/backend.mjs','docs/WEBGPU.md','evidence/webgpu/inference.json','evidence/webgpu/page-1.zip','tests/gpu-trace.mjs')) {
        if (!$manifest.ContainsKey($required)) { throw "Missing $required" }
    }
    $isFull = $path -match 'windows-x64\.zip$'
    foreach ($required in @('runtime/node.exe','web/models/DT-OCR-1.0-Q8_0.gguf','web/models/mmproj-DT-OCR-1.0-f16.gguf','web/models/PP-DocLayoutV4.onnx','web/vendor/wllama.wasm','web/offline-index.js')) {
        if ($manifest.ContainsKey($required) -ne $isFull) { throw "Wrong archive variant for $required" }
    }
    [Int64]$size = 0
    $sha = [System.Security.Cryptography.SHA256]::Create()
    try {
        foreach ($key in $manifest.Keys) {
            if (!$items.ContainsKey($key)) { throw "Listed file missing $key" }
            $entry = $items[$key]
            $stream = [System.IO.BufferedStream]::new($entry.Open(), 1048576)
            try { $digest = [BitConverter]::ToString($sha.ComputeHash($stream)).Replace('-','').ToLowerInvariant() }
            finally { $stream.Dispose() }
            if ($digest -cne $manifest[$key]) { throw "SHA-256 mismatch $key" }
            $size += $entry.Length
        }
    } finally { $sha.Dispose() }
    [PSCustomObject]@{ File = [IO.Path]::GetFileName($path); Verified = $manifest.Count; UncompressedBytes = $size; Portable = $isFull }
} finally { $zip.Dispose() }
