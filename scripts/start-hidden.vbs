Option Explicit
Dim fso, shell, scriptDir, projectDir, nodeExe, watchdogScript, cmd
Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")

scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)
projectDir = fso.GetParentFolderName(scriptDir)
watchdogScript = fso.BuildPath(scriptDir, "watchdog.mjs")

If fso.FileExists("E:\Dev_Tools\nodejs\node.exe") Then
  nodeExe = "E:\Dev_Tools\nodejs\node.exe"
Else
  nodeExe = "node.exe"
End If

shell.CurrentDirectory = projectDir
cmd = """" & nodeExe & """ """ & watchdogScript & """"
shell.Run cmd, 0, False
