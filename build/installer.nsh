!macro preInit
  ${IfNot} ${UAC_IsInnerInstance}
    StrCpy $LANGUAGE 2052
  ${EndIf}
!macroend

!macro customInit
  ${IfNot} ${UAC_IsInnerInstance}
    SetShellVarContext current
    CreateDirectory "$APPDATA\简记"
    FileOpen $0 "$APPDATA\简记\installer-language.txt" w
    FileWrite $0 "$LANGUAGE"
    FileClose $0
  ${EndIf}
!macroend
