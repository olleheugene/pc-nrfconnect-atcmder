## 1.3.3

-   DFU tab: the Image section is laid out as a form with aligned labels, and the Upload, Read image list and Reset device buttons in a row below it.

## 1.3.2

-   Fix: the update from GitHub failed with "EINVAL: invalid argument, rename".
-   HELP tab: the Modem firmware section says that the AT command list does not depend on the modem firmware version; the table of firmware and NCS versions is removed.

## 1.3.0

-   Updates from GitHub: at start-up ATCMDer looks for a newer release. A dialog shows its release notes and asks whether to update; download and installation share one progress bar. A version can be skipped. Restart nRF Connect for Desktop after an update.

## 1.2.4

-   Side panel: the Terminal group is open by default.
-   Serial port: with several ports on a device the first one is selected automatically, all of them stay in the list.
-   **Clear Terminal** is coloured (with a border) while the terminal has text.

## 1.2.3

-   TERMINAL and AT COMMANDS tabs: a **−** button deletes the current page of slots (the **+** button adds one).

## 1.2.2

-   Side panel: the Terminal Mode and Terminal groups are one Terminal group.

## 1.2.1

-   Terminal Mode: **Show timestamp** starts every output line with the time it arrived (also in the saved log).

## 1.2.0

-   DFU tab: MCUboot serial recovery through `nrfutil mcu-manager`. Upload a .bin, .hex or multi-image .zip, read the image list, reset the device. The target is an image number or a slot (direct upload); the terminal connection is closed during the operation and restored afterwards.
-   Terminal group: **Stream File** sends a file to the device, **Scroll to bottom** has a new icon.
-   Slots of the TERMINAL and AT COMMANDS tabs can be reordered by dragging their number; holding a slot on the page buttons turns the page.
-   Reset device (J-Link) works with newer boards: nrfutil device 2.19.3 is required.

## 1.1.0

-   AT COMMANDS tab: command lists per device family (nRF9160, nRF91x1, nRF93M1, nRF5x Series), automatic family selection, groups with counts, word search in commands and descriptions, and AT commands fetched from the Nordic technical documentation at start-up with an offline cache.
-   Custom commands with groups: add, load and save them; edited slots are added automatically.
-   Radio test and Wi-Fi Radio test shell commands for the nRF5x Series.
-   HIGHLIGHT tab: ten texts, each with its own colour, highlight matching terminal lines.
-   Terminal: find (Ctrl/Cmd+F), Clear Terminal, Save terminal log, Auto scroll and Scroll to bottom.
-   Sequential send uses one Sequential time interval (0-10000 ms) set in the side panel.
-   SEQUENCE CHART: Diagram view; Shell keystrokes are included.
-   Reset device (J-Link) button.
-   Serial port: more baud rates (230400, 460800, 921600), automatic port selection and fixes for reconnecting and for USB-UART devices.
-   HELP tab with supported NCS / modem firmware versions; README rewritten.

## 1.0.0

-   Initial port of ATCMDer (Python/PySide6) to an nRF Connect for Desktop app.
-   Serial connection with detailed settings (data/stop bits, parity, flow control, line ending, RTS/DTR).
-   ANSI colour terminal with line numbers, timestamps, find, history and save.
-   Predefined command groups (3-10) with paged lists, per-row HEX/ASCII mode and wait time, sequential send.
-   Load/save command lists in the desktop ATCMDer YAML format.
-   SEQUENCE CHART tab with the TX/RX exchange and export.
