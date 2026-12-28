' Runs the daily backup without opening a console window.
' Arguments: <node.exe or Chat Suitcase.exe> <backupCli.js> <profile.json>
' ELECTRON_RUN_AS_NODE makes the desktop app's own exe run the script as plain Node; node.exe ignores it.
Set args = WScript.Arguments
Set sh = CreateObject("WScript.Shell")
sh.Environment("PROCESS").Item("ELECTRON_RUN_AS_NODE") = "1"
cmd = """" & args(0) & """ """ & args(1) & """ --profile """ & args(2) & """"
sh.Run cmd, 0, True
