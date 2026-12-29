#!/bin/sh
# Like start-chomiii.command, and your laptop or phone on the same Wi-Fi can open chomiii too.
export CHOMIII_DEVICES=1
exec sh "$(dirname "$0")/start-chomiii.command"
