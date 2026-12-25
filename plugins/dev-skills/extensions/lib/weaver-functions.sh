__weaver_script=$1
__weaver_report=$2
__weaver_call=${PI_TOOL_CALL_ID-}

function __weaver {
  local status=90
  if [ "${PI_TOOL_CALL_ID-}" = "$__weaver_call" ]; then
    status=0
    command node "$__weaver_script" "$__weaver_report" "$@" || status=$?
  else
    unset -f mv rm git
  fi
  case $status in
    0) return 0 ;;
    91) return 1 ;;
    *) command "$@" ;;
  esac
}

function mv { __weaver mv "$@"; }
function rm { __weaver rm "$@"; }
function git {
  case " $* " in
    *' mv '* | *' rm '*) __weaver git "$@" ;;
    *) command git "$@" ;;
  esac
}
