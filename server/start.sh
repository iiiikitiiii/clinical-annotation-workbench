#!/bin/sh
set -eu
umask 077
cd -P "$(dirname -- "$0")"
if [ "$(uname -s)" != Linux ] || [ "$(uname -m)" != x86_64 ]; then
  echo '本部署包需要 Linux x86_64。' >&2
  exit 1
fi
if [ ! -x ./runtime/node ]; then
  echo '缺少运行程序或执行权限，请在 Linux 上用 tar -xzf 完整解压。' >&2
  exit 1
fi
if ! command -v flock >/dev/null 2>&1; then
  echo '当前系统缺少 util-linux 的 flock 命令，无法保证草稿单进程写入。' >&2
  exit 1
fi
: "${DATA_DIR:=$PWD/data/drafts}"
case "$DATA_DIR" in
  /*) ;;
  *) echo '请用绝对路径设置 DATA_DIR。' >&2; exit 1 ;;
esac
export DATA_DIR
mkdir -p -- "$DATA_DIR"
# Keep the lock across exec so even a second port cannot write the same drafts.
exec 9>>"$DATA_DIR/.writer.lock"
if ! flock -n 9; then
  echo '草稿目录无法加锁，请确认已有服务是否正在使用该目录。' >&2
  exit 1
fi
exec ./runtime/node ./server/intranet.cjs
