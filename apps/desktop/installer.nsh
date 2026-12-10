!macro customUnInstall
  IfSilent keepUserData
  MessageBox MB_YESNO|MB_ICONQUESTION "Remove RungeBot's database, backups, and settings from your user profile? This cannot be undone." IDNO keepUserData
  RMDir /r "$APPDATA\RungeBot"
  keepUserData:
!macroend
