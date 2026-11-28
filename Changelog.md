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
