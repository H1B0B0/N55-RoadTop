#!/bin/sh
set -eu
cd "$(dirname "$0")"
classes=$(mktemp -d)
trap 'rm -rf "$classes"' EXIT
java -m jdk.compiler/com.sun.tools.javac.Main -encoding UTF-8 -source 17 -target 17 \
    -Xlint:all,-options -d "$classes" \
    app/src/main/java/fr/n55/dashboard/ElmReader.java test/ElmReaderTest.java \
    app/src/main/java/fr/n55/dashboard/ConfirmedCodes.java test/ConfirmedCodesTest.java \
    app/src/main/java/fr/n55/dashboard/Handoff.java test/HandoffTest.java
java -cp "$classes" fr.n55.dashboard.HandoffTest
java -cp "$classes" fr.n55.dashboard.ConfirmedCodesTest
java -cp "$classes" fr.n55.dashboard.ElmReaderTest
