@echo off
setlocal
cd /d "%~dp0"
powershell.exe -NoProfile -NonInteractive -Command "$reg='Software\Google\Chrome\NativeMessagingHosts\cn.livechat.jpzh';$root=[Microsoft.Win32.Registry]::CurrentUser;$k=$root.OpenSubKey($reg);if($k){$same=$k.GetValue('') -eq (Resolve-Path '.\host.json').Path;$k.Close();if($same){$root.DeleteSubKey($reg)}}"

