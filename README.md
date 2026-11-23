# ATCMDer for nRF Connect for Desktop

Serial terminal with one-click predefined commands and timed sequential send,
ported from the Python/PySide6 [ATCMDer](https://github.com/olleheugene/atcmder).

![ATCMDer](docs/main.png)

## Features

-   ANSI colour terminal, line numbers, timestamps, find, command history, save to file
-   Predefined command list in pages of 10 slots (15 in the AT COMMANDS tab)
-   Per-command **HEX / ASCII** mode and a **sequential time interval** (0-10000 ms); **Sequential Send** runs the checked rows
-   Same YAML list format as the desktop app (see `examples/`): use *Load...* / *Save...*
-   SEQUENCE CHART tab showing the TX/RX exchange with time deltas

## Not ported

The Python app's file-drop HEX transfer, external-command button, CSS themes (nRF Connect's theme is used),
multi-window and PDF chart export are not part of this version. Settings, lists and history are kept in the
app's local storage instead of YAML files in the config folder.

## Build and install

```sh
npm install
npm run check          # types (and lint where available)
npm test
npm run package        # builds and creates pc-nrfconnect-atcmder-<version>.tgz
./install-local.sh     # installs it as a local app
```

Restart nRF Connect for Desktop; ATCMDer appears under **Local apps**.
For development, `npm run watch` and link the app as described in the
[pc-nrfconnect-shared](https://github.com/NordicSemiconductor/pc-nrfconnect-shared) documentation.
