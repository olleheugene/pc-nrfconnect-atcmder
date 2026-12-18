# ATCMDer for nRF Connect for Desktop

A serial terminal for talking to Nordic devices, with one-click predefined commands, timed sequential send, a searchable AT command reference, text highlighting and a sequence chart of the exchange.
**Ported from the Python/PySide6 [ATCMDer](https://github.com/olleheugene/atcmder) to nRF Connect for Desktop.**

![image-20261123122907610](./docs/image-20261123122907610.png)

## Contents

-   [Quick start](#quick-start)
-   [Side panel](#side-panel)
-   [TERMINAL tab](#terminal-tab)
-   [AT COMMANDS tab](#at-commands-tab)
-   [HIGHLIGHT tab](#highlight-tab)
-   [SEQUENCE CHART tab](#sequence-chart-tab)
-   [HELP tab](#help-tab)
-   [File formats](#file-formats)
-   [Not ported](#not-ported)
-   [Build and install](#build-and-install)

## Quick start

1. Select a device with the device selector (top left). The serial port is chosen for you; if the device has several ports the first one is selected, and you can change it under **Serial Port**.
2. Press **Connect**.
3. Type a command in the input line of the TERMINAL tab and press Enter, or click **Send** on a slot.
4. Check several slots (click their numbers) and press **Sequential** to send them one after another.

## Side panel

| Group | What it does |
| --- | --- |
| **Serial Port** | Port selection and **Connect / Disconnect**. Only the ports of the selected device are listed; a device without detected ports falls back to the system's ports. |
| **Serial Settings** | Baud rate (up to 1 000 000, including 230400, 460800 and 921600), data bits, stop bits, parity and flow control (RTS/CTS, DTR/DSR, XON/XOFF). Settings are remembered per device. |
| **Terminal Mode** | **Line** or **Shell** (see below), plus the options of each mode. |
| **AT Command List** | **Sequential time interval** (0-10000 ms) and **Load** / **Save** of the slot contents. |
| **Terminal** | **Clear Terminal** and **Save terminal log**. |

When a Nordic DK is selected, the command list family of the AT COMMANDS tab is chosen automatically (nRF91 / nRF93 modems get their AT list, other Nordic boards get the nRF5x Series list). You can change it afterwards.

## TERMINAL tab

The tab has the **AT command slots** on the left and the terminal on the right. Drag the divider to resize them, or click its arrow to collapse the slots.

![image-20261123123427753](./docs/image-20261123123427753.png)

### Terminal

-   ANSI colour output (xterm.js) of everything received and sent.
-   **Line mode:** type in the input line below the terminal and press Enter. Up / Down browse the command history, Ctrl+U clears the line. Options: *Clear on Send* and the *Line Ending* (NONE, LF, CR, CRLF).
-   **Shell mode:** every key goes straight to the device, for shells with their own line editing and tab completion (Zephyr shell, Linux console). *Device controls echo* tells ATCMDer whether the device echoes what you type; turn it off if it does not.
-   **Find:** Ctrl+F (Cmd+F on macOS) opens a search bar. Enter goes to the next match, Shift+Enter to the previous one, Esc closes it. The number of matches is shown.
-   **Highlight:** lines containing a text from the HIGHLIGHT tab are coloured.
-   **Clear Terminal** and **Save terminal log** are in the side panel.

### AT command slots

-   Pages of 10 slots; **+ Page** adds a page and **‹ ›** switch between them.
-   Each slot has a text field, an **ASCII / HEX** toggle, a **Send** button and an **✕** that clears it.
-   **HEX mode:** the slot is sent as raw bytes without a line ending. `0x12 0x23`, `12 23` and `1223` are
    all normalised to `12 23`. Sent HEX data appears in the terminal as `HEX: 12 23`.
-   **Sequential send:** click a slot number to include or exclude it. **Sequential** sends the included slots in order, waiting the *Sequential time interval* after each one. **Stop** cancels the run; the current step is shown as `(n/total)`.
-   The slot list is saved automatically and restored when the app starts.

## AT COMMANDS tab

A browsable list of commands for the connected device family. Click a command to put it into the selected slot (click a slot number or field to choose one, otherwise the next empty slot is used), or drag it onto a slot. The same slots are shown at the left, as in the TERMINAL tab.

![image-20261123123517405](./docs/image-20261123123517405.png)

-   **Family:** *Follow device* (automatic), *nRF9160*, *nRF91x1*, *nRF93M1* or *nRF5x Series*.**Open reference** opens the matching documentation when a family other than *Follow device* is chosen.
-   **Groups:** chips filter the list by group, each with the number of commands in it. *All* shows everything.
-   **Search:** every word you type must appear in the command or in its description.
-   **Tech docs:** at start-up the commands of Nordic's AT command reference are fetched from the technical documentation and sorted into groups following the sections of that reference. They are merged with a curated list of common commands. Without an internet connection the list saved by the last successful check is used. The date of that check is shown at the bottom right; **Update** checks again.
-   **nRF5x Series:** holds the shell commands of the Radio test sample (`start_channel`,
    `start_tx_modulated_carrier`, `print_rx`, ...) and the Wi-Fi Radio test sample (`wifi_radio_test ...`).
    They are shell commands, not AT commands, so use them in Shell mode on a device that runs that sample.
    These groups appear only for the nRF5x Series.
-   **Custom commands:**
    -   **+ Custom** adds a command with an optional description and group. New groups can be created here; the built-in groups and *All* cannot be used for your own commands.
    -   Editing a slot's text adds it automatically as a custom command (group *Custom* unless you choose another).
    -   **Load custom...** / **Save custom...** read and write custom commands, with their groups.
-   **Load N into slots** copies the commands of the current group/search into the slots; **Clear slots** empties all slots after a confirmation.

## HIGHLIGHT tab

Ten slots, built like the AT command slots. Enter a text and every terminal line that contains it is highlighted in that slot's colour. The slot number has the same colour, and clicking the number switches that highlight on or off. The list is saved automatically.

![image-20261123123532639](./docs/image-20261123123532639.png)

## SEQUENCE CHART tab

The TX / RX exchange with the time between messages.

![image-20261123123633496](./docs/image-20261123123633496.png)

-   **Table view:** one row per message, with the time delta to the previous one. Shell keystrokes are included.
-   **Diagram view** (toggle): a ladder diagram of TX and RX like the sequence chart of the RF PHY Test Mode app.
-   **Export...** saves the chart as text.

## HELP tab

A short guide to the features above, the supported NCS and modem firmware versions per modem family (nRF9160, nRF91x1, nRF93M1) and the HEX mode.

## File formats

Slot lists (**Load** / **Save** in the side panel) use the YAML format of the desktop ATCMDer; see
`examples/atcmder_predefined_cmd_*.yaml`:

```yaml
- index: 0
  checked: false
  title:
    text: AT+CEREG=1
    disabled: false
  time: 5.0        # ignored: the Sequential time interval of the side panel is used
  hexmode: false
```

Custom commands (**Load custom...** / **Save custom...**) accept `.yaml`, `.json` and `.txt`; see
`examples/custom_commands.yaml` and `examples/custom_commands.txt`:

```yaml
- text: AT%XSYSTEMMODE?
  description: Read the system mode
  group: Modem        # optional
- AT+CFUN?            # a plain string is also fine
```

```text
# one command per line: text, optional description and optional group, separated by Tab
AT+CGMR	Modem firmware revision	Modem
```

## Not ported

The Python app's file-drop HEX transfer, external-command button, CSS themes (nRF Connect's theme is used),
multi-window and PDF chart export are not part of this version. Settings, lists and history are kept in the
app's local storage instead of YAML files in the config folder. Per-command wait times are replaced by the
single Sequential time interval.

## Build and install

ATCMDer is installed as a **local app** of nRF Connect for Desktop. Requirements: nRF Connect for Desktop 5.2.0 or newer, and Node.js with npm to build it.

### Install with the script (macOS / Linux)

```sh
npm install
npm test               # optional
npm run package        # builds and creates pc-nrfconnect-atcmder-<version>.tgz
./install-local.sh     # unpacks the newest .tgz into the local apps folder
```

`install-local.sh` replaces any previous copy in `~/.nrfconnect-apps/local/pc-nrfconnect-atcmder`. To install a specific package, pass it as an argument: `./install-local.sh pc-nrfconnect-atcmder-1.2.3.tgz`.

### Manual Install (any OS, e.g. Windows)

1. Run `npm install` and `npm run package`.
2. Create the folder `.nrfconnect-apps/local/pc-nrfconnect-atcmder` in your home directory (delete it first if it exists).
3. Extract the `.tgz` into it so that `package.json` and `dist/` are directly inside that folder, not in an extra `package/` subfolder (`tar -xzf <file>.tgz -C <folder> --strip-components=1`).

​	or

1. Drag and drop the `.tgz` file into nRF Connect for Desktop.

### Start the app

Restart nRF Connect for Desktop. ATCMDer appears under **Local apps**; click **Open**. After installing a new build, restart nRF Connect for Desktop again to load it.

### Updates from GitHub

At start-up ATCMDer looks up the latest release of this repository on GitHub. When it is newer than the installed version, a dialog shows its release notes and asks whether to update; **Update** downloads the package and installs it with one progress bar, **Skip this version** stops asking for that version. Restart nRF Connect for Desktop afterwards. Without a connection the app starts as usual.

To publish an update: raise the version (`package.json`, `package-lock.json`, `Changelog.md`), run `npm run package`, and create a GitHub release with the tag `v<version>`, the notes as its description and `pc-nrfconnect-atcmder-<version>.tgz` attached. The repository must be public for the app to read the release.

### Development

`npm run watch` rebuilds on every change and `npm run check` runs the type check (and lint where available). Link the app as described in the [pc-nrfconnect-shared](https://github.com/NordicSemiconductor/pc-nrfconnect-shared) documentation.
