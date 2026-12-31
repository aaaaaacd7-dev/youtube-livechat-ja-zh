# Windows PowerShell 5.1 / x64. No machine-wide settings.
[CmdletBinding()]
param([switch]$BuildOnly,[switch]$NoRegister,[switch]$Offline)
$ErrorActionPreference='Stop'
Set-Location -LiteralPath $PSScriptRoot
$engine=Join-Path $PSScriptRoot 'engine'
$manifest=Get-Content -Raw -Encoding UTF8 -LiteralPath '.\extension\manifest.json' | ConvertFrom-Json
$sha=[Security.Cryptography.SHA256]::Create()
$bytes=$sha.ComputeHash([Convert]::FromBase64String($manifest.key))
$id=-join ($bytes[0..15] | ForEach-Object { [char](97+($_ -shr 4)); [char](97+($_ -band 15)) })
if($id -ne 'gkcmbdplcnedgeeicliojnpijddhbdlg'){throw '扩展 ID 校验失败'}
$compiler="$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if(!(Test-Path $compiler)){throw '需要 Windows x64 和 .NET Framework 4.8'}
function Test-Hash($Path,$Hash){
    (Test-Path -LiteralPath $Path -PathType Leaf) -and ((Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash -eq $Hash)
}
function Get-Verified($Url,$Path,$Hash){
    if(Test-Hash $Path $Hash){return}
    if($Offline){throw "离线校验失败 $Path"}
    $part="$Path.part"
    & curl.exe --fail --location --retry 2 --connect-timeout 20 --proto '=https' --output $part $Url
    if($LASTEXITCODE -ne 0){throw "下载失败，请检查网络后重试 $Path"}
    if(!(Test-Hash $part $Hash)){throw "SHA-256 校验失败，未安装 $part"}
    Move-Item -LiteralPath $part -Destination $Path -Force
}
if(!$BuildOnly){
    if(!(Test-Path -LiteralPath $engine)){New-Item -ItemType Directory -Path $engine | Out-Null}
    $model=Join-Path $engine 'mt.gguf'
    $modelHash='4383ac0c3c8e476de98ff979c2a3f069f8c4fb385e7860cf2d28da896cc477c7'
    if(!(Test-Hash $model $modelHash)){
        if($Offline){throw '找不到经过校验的模型'}
        Write-Host '需要从 Hugging Face 下载约 1.13 GB 的腾讯 HY-MT1.5 模型。请先阅读 License-model.txt。许可范围不含欧盟、英国和韩国。'
        if((Read-Host '如符合使用条件并接受许可，输入 YES 继续') -cne 'YES'){throw '已取消下载'}
        Get-Verified 'https://huggingface.co/tencent/HY-MT1.5-1.8B-GGUF/resolve/265b2e615a7dc9b06c435dc878829ad99a512ba2/HY-MT1.5-1.8B-Q4_K_M.gguf' $model $modelHash
    }
    $files=Get-Content -Raw -Encoding UTF8 -LiteralPath '.\runtime.json'|ConvertFrom-Json
    $missing=@($files | Where-Object {!(Test-Hash (Join-Path $engine $_.file) $_.sha256)})
    if($missing.Count){
        $zip=Join-Path $engine 'llama-b13852.zip'
        Get-Verified 'https://github.com/ggml-org/llama.cpp/releases/download/b13852/llama-b13852-bin-win-vulkan-x64.zip' $zip 'be9ab01bd55391629e8632b16af314a043e6b228c8ede02118f3bea07b31cdf9'
        $stage=Join-Path $engine ('install-'+[guid]::NewGuid().ToString('N'))
        Expand-Archive -LiteralPath $zip -DestinationPath $stage
        foreach($entry in $missing){
            $src=Join-Path $stage $entry.file
            if(!(Test-Hash $src $entry.sha256)){throw "运行库校验失败 $src"}
            Copy-Item -LiteralPath $src -Destination $engine -Force
        }
        if((Split-Path (Resolve-Path -LiteralPath $stage).Path -Parent) -eq $engine -and (Split-Path $stage -Leaf) -match '^install-[a-f0-9]{32}$'){
            Remove-Item -LiteralPath $stage -Recurse -Force
        }
        Remove-Item -LiteralPath $zip
    }
}
# Build from the reviewed source. Updating an in-use executable requires a paused extension.
& $compiler /nologo /codepage:65001 /nowarn:0649 /platform:x64 /target:winexe /r:System.Web.Extensions.dll /out:Host.new.exe Host.cs
if($LASTEXITCODE -ne 0){throw '编译失败'}
$exe=Join-Path $PSScriptRoot 'Host.exe'
if(Test-Path -LiteralPath $exe){
    try{[IO.File]::Replace((Join-Path $PSScriptRoot 'Host.new.exe'),$exe,(Join-Path $PSScriptRoot 'Host.previous.exe'))}
    catch{throw '更新前请先在扩展中暂停翻译，再重试。'}
}else{Move-Item -LiteralPath '.\Host.new.exe' -Destination $exe}
if($BuildOnly -or $NoRegister){Write-Host 'Build OK';exit 0}
$path=Join-Path $PSScriptRoot 'host.json'
$config=@{name='cn.livechat.jpzh';type='stdio';description='Local JA to ZH';path=$exe;allowed_origins=@("chrome-extension://$id/")}
[IO.File]::WriteAllText($path,($config|ConvertTo-Json),(New-Object Text.UTF8Encoding($false)))
$key=[Microsoft.Win32.Registry]::CurrentUser.CreateSubKey('Software\Google\Chrome\NativeMessagingHosts\cn.livechat.jpzh')
try{$key.SetValue('',$path)}finally{$key.Close()}
Write-Host "弹幕译站 $($manifest.version) 已注册。在 Chrome 加载或重新加载 extension 文件夹，然后刷新直播页。"

