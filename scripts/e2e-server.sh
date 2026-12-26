#!/bin/sh
# The server the e2e suite drives: a PRODUCTION build, on $E2E_PORT.
#
# It used to be `next dev`, which compiles each route the first time a test
# opens it and serves unminified React after that, so the suite spent most of
# its time waiting for a compiler, and tested code nobody is ever served.
#
#   E2E_PREBUILT=1  use the build already in .next (CI builds once and hands the
#                   same one to every leg; scripts and shards can too).
#
# Working on one spec and want hot reload instead? Run `npm run e2e:server:dev`
# in another terminal; Playwright reuses whatever is already on the port.
set -e

if [ -z "$E2E_PREBUILT" ]; then
  next build
fi
exec next start -p "${E2E_PORT:-3100}"
