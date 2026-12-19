#!/usr/bin/env python3
"""Build or statically check Go code with the shared release policy. Never run tests."""

import argparse
import json
from pathlib import Path
import shlex
import subprocess
import sys

from build_support import REPO, add_build_arguments, inspect_server, options_from_args, prepare_build


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    add_build_arguments(parser)
    parser.add_argument('--race', action='store_true')
    parser.add_argument('--ldflags', default='-s -w')
    parser.add_argument('command', choices=['build', 'vet', 'test'])
    parser.add_argument('arguments', nargs=argparse.REMAINDER)
    args = parser.parse_args()
    controlled = {'tags', 'mod', 'modfile', 'trimpath', 'buildvcs', 'race', 'ldflags'}
    if any(arg.startswith('-') and arg.split('=', 1)[0].lstrip('-') in controlled for arg in args.arguments):
        parser.error('use the named build options before the command; build-policy flags cannot be overridden')
    if args.command == 'test':
        # Go stops processing its own flags at -args/--. A later -c would
        # otherwise pass this check while the command still ran tests locally.
        forwarded = any(arg == '--' or arg.split('=', 1)[0].lstrip('-') == 'args' for arg in args.arguments)
        overrides = any(arg.startswith('-') and arg.split('=', 1)[0].lstrip('-') == 'c' and arg != '-c'
                        for arg in args.arguments)
        if '-c' not in args.arguments or forwarded or overrides:
            parser.error('local test execution is disabled in build_go.py; use test -c without argument forwarding, or run go test directly')
    server = any(p.rstrip('/') == './cmd/server' for p in args.arguments)
    if args.command == 'build' and server and '-o' not in args.arguments:
        parser.error('server builds require -o PATH so the artifact can be checked and recorded')
    options = options_from_args(args)
    env, flags, metadata = prepare_build(options)
    command = ['go', args.command, *flags]
    if args.command != 'vet':
        command.append('-ldflags=' + args.ldflags)
    command.extend(args.arguments)
    print(shlex.join(command), flush=True)
    subprocess.run(command, cwd=REPO, env=env, check=True)
    if args.command == 'build' and '-o' in args.arguments:
        binary = Path(args.arguments[args.arguments.index('-o') + 1])
        if not binary.is_absolute():
            binary = REPO / binary
        if server:
            metadata['artifact'] = inspect_server(binary, options)
        metadata['command'] = command
        Path(str(binary) + '.build.json').write_text(json.dumps(metadata, indent=2) + '\n')


if __name__ == '__main__':
    try:
        main()
    except (OSError, RuntimeError, subprocess.SubprocessError) as error:
        print('ERROR ' + str(error), file=sys.stderr)
        raise SystemExit(1)
