param(
    [Parameter(Mandatory=$true)][string]$JobsFile,
    [uint32]$Bitrate = 192000
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime

$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and
    $_.GetParameters().Count -eq 1 -and
    $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
})[0]

$asTaskProgress = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and
    $_.GetParameters().Count -eq 1 -and
    $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncActionWithProgress`1'
})[0]

function AwaitOp($WinRtTask, $ResultType) {
    $netTask = $asTaskGeneric.MakeGenericMethod($ResultType).Invoke($null, @($WinRtTask))
    $netTask.Wait(-1) | Out-Null
    return $netTask.Result
}

function AwaitProg($WinRtTask, $ProgType) {
    $netTask = $asTaskProgress.MakeGenericMethod($ProgType).Invoke($null, @($WinRtTask))
    $netTask.Wait(-1) | Out-Null
}

[Windows.Storage.StorageFile, Windows.Storage, ContentType=WindowsRuntime] | Out-Null
[Windows.Storage.StorageFolder, Windows.Storage, ContentType=WindowsRuntime] | Out-Null
[Windows.Media.MediaProperties.MediaEncodingProfile, Windows.Media.MediaProperties, ContentType=WindowsRuntime] | Out-Null
[Windows.Media.Transcoding.MediaTranscoder, Windows.Media.Transcoding, ContentType=WindowsRuntime] | Out-Null

function TranscodeToM4a($srcStorageFile, $dstFolder, $dstName, $targetBitrate) {
    $outFile = AwaitOp ($dstFolder.CreateFileAsync($dstName, [Windows.Storage.CreationCollisionOption]::ReplaceExisting)) ([Windows.Storage.StorageFile])
    $profile = [Windows.Media.MediaProperties.MediaEncodingProfile]::CreateM4a([Windows.Media.MediaProperties.AudioEncodingQuality]::High)
    if ($targetBitrate -ge 96000 -and $targetBitrate -le 192000) {
        $profile.Audio.Bitrate = $targetBitrate
    }
    $transcoder = New-Object Windows.Media.Transcoding.MediaTranscoder
    $prep = AwaitOp ($transcoder.PrepareFileTranscodeAsync($srcStorageFile, $outFile, $profile)) ([Windows.Media.Transcoding.PrepareTranscodeResult])
    if (-not $prep.CanTranscode) {
        throw ("CannotTranscode:" + $prep.FailureReason.ToString())
    }
    AwaitProg ($prep.TranscodeAsync()) ([double])
}

$rawJson = [System.IO.File]::ReadAllText($JobsFile, [System.Text.Encoding]::UTF8)
$jobs = $rawJson | ConvertFrom-Json
if ($jobs -isnot [System.Array]) { $jobs = @($jobs) }

$folderCache = @{}

foreach ($job in $jobs) {
    $id = [string]$job.id
    $inPath = [System.IO.Path]::GetFullPath([string]$job.input)
    $outPath = [System.IO.Path]::GetFullPath([string]$job.output)
    $outDir = [System.IO.Path]::GetDirectoryName($outPath)
    $outName = [System.IO.Path]::GetFileName($outPath)

    try {
        if (-not (Test-Path $outDir)) {
            New-Item -ItemType Directory -Force -Path $outDir | Out-Null
        }
        if (-not $folderCache.ContainsKey($outDir)) {
            $folderCache[$outDir] = AwaitOp ([Windows.Storage.StorageFolder]::GetFolderFromPathAsync($outDir)) ([Windows.Storage.StorageFolder])
        }
        $folder = $folderCache[$outDir]
        $inFile = AwaitOp ([Windows.Storage.StorageFile]::GetFileFromPathAsync($inPath)) ([Windows.Storage.StorageFile])

        try {
            TranscodeToM4a $inFile $folder $outName $Bitrate
        } catch {
            # Two-stage fallback for Hi-Res 24-bit/96kHz/192kHz FLAC: decode to standard 16-bit WAV first, then encode AAC M4A
            $tmpWavName = "." + $id + ".stage.wav"
            $tmpWavPath = Join-Path $outDir $tmpWavName
            try {
                $wavFile = AwaitOp ($folder.CreateFileAsync($tmpWavName, [Windows.Storage.CreationCollisionOption]::ReplaceExisting)) ([Windows.Storage.StorageFile])
                $wavProfile = [Windows.Media.MediaProperties.MediaEncodingProfile]::CreateWav([Windows.Media.MediaProperties.AudioEncodingQuality]::High)
                $tcWav = New-Object Windows.Media.Transcoding.MediaTranscoder
                $prepWav = AwaitOp ($tcWav.PrepareFileTranscodeAsync($inFile, $wavFile, $wavProfile)) ([Windows.Media.Transcoding.PrepareTranscodeResult])
                if (-not $prepWav.CanTranscode) {
                    throw ("WavStageFailed:" + $prepWav.FailureReason.ToString())
                }
                AwaitProg ($prepWav.TranscodeAsync()) ([double])

                $wavRead = AwaitOp ([Windows.Storage.StorageFile]::GetFileFromPathAsync($tmpWavPath)) ([Windows.Storage.StorageFile])
                TranscodeToM4a $wavRead $folder $outName $Bitrate
            } finally {
                if (Test-Path $tmpWavPath) {
                    Remove-Item $tmpWavPath -Force -ErrorAction SilentlyContinue
                }
            }
        }

        Write-Output ("OK`t" + $id)
    } catch {
        $ex = $_.Exception
        while ($ex.InnerException) { $ex = $ex.InnerException }
        $msg = ($ex.Message -replace '[\r\n\t]+', ' ').Trim()
        Write-Output ("FAIL`t" + $id + "`t" + $msg)
    }
}
