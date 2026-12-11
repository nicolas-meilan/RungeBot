; The license page (build/license.txt: the terms of use and the privacy policy) asks for a check before Next.
; ASCII only: NSIS reads this file in the system code page.
!define MUI_LICENSEPAGE_CHECKBOX
!define MUI_LICENSEPAGE_CHECKBOX_TEXT "I accept the terms of use and the privacy policy"

!macro customUnInstall
  IfSilent keepUserData
  MessageBox MB_YESNO|MB_ICONQUESTION "Remove RungeBot's database, backups, and settings from your user profile? This cannot be undone." IDNO keepUserData
  RMDir /r "$APPDATA\RungeBot"
  keepUserData:
!macroend
