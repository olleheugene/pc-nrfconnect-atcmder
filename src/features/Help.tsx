/*
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */
import React from 'react';

export default () => (
    <div className="atcmder-help">
        <h4>ATCMDer</h4>
        <p>
            Send predefined commands with one click, type commands in the
            terminal input, or run the checked commands one after another with
            the sequential time interval set in the side panel. Command lists
            use the same YAML format as the desktop ATCMDer, so existing files
            can be loaded with <em>Load...</em> and saved with <em>Save...</em>.
        </p>
        <h5>AT Commands</h5>
        <p>
            Drag a command from the <em>AT COMMANDS</em> tab onto a slot on the
            left, or click it to place it into the selected slot (click a slot
            number or field to choose one; otherwise the next empty slot is
            used).
        </p>
        <p>
            The list is a curated set of common commands plus the commands of
            Nordic&apos;s AT command reference, read from the technical
            documentation each time the app starts; they are sorted into groups
            by the sections of the reference. Without an internet connection the
            list saved at the last successful check is used; its date is shown
            at the bottom right, and <em>Update</em> checks again. Syntax can
            differ between modem firmware versions, so check the reference for
            the version on your device (<em>Open reference</em>).
        </p>
        <p>
            For the nRF5x Series (nRF52 / nRF53 / nRF54 / nRF70) the list is{' '}
            <em>nRF5x Series</em>: it is chosen automatically for a Nordic board
            that is not an nRF91 / nRF93 and holds the shell commands of the
            Radio test sample (<code>start_channel</code>,{' '}
            <code>start_tx_modulated_carrier</code>, <code>print_rx</code>, ...)
            for testing the radio of a device that runs that sample. They are
            typed into the shell, not AT commands, so use them in Shell mode on
            the serial port of that device. The <em>Wi-Fi Radio test</em> group
            has the <code>wifi_radio_test</code> commands of the Wi-Fi Radio
            test sample for the nRF70 Series: <code>init</code> first, then the
            TX parameters, <code>tx 1</code> last.
        </p>
        <p>
            Use <em>+ Custom</em> to add your own commands, optionally in a new
            group; commands without a group go to <em>Custom</em>. A slot you
            edit is added as a custom command automatically.{' '}
            <em>Load custom...</em> and <em>Save custom...</em> read and write
            custom commands as .yaml, .json or .txt files. The search finds
            words in the command and in its description.{' '}
        </p>
        <h5>Supported NCS / modem firmware</h5>
        <p>
            The AT command lists follow the Nordic AT command reference of each
            modem family. The app talks to the modem over the serial port, so
            what matters is the modem firmware on the device; the nRF Connect
            SDK (NCS) versions below are those Nordic lists as verified with
            that firmware.
        </p>
        <table className="atcmder-shortcuts">
            <tbody>
                <tr>
                    <td>nRF9160</td>
                    <td>
                        Modem firmware 1.3.x (up to 1.3.7), NCS up to v3.4.0 LTS
                    </td>
                </tr>
                <tr>
                    <td>nRF91x1</td>
                    <td>
                        Modem firmware 2.0.x (nRF9161: 2.0.4), NCS up to v3.4.0
                        LTS
                    </td>
                </tr>
                <tr>
                    <td>nRF93M1</td>
                    <td>
                        Modem firmware 1.5.x (LABA), 2.1.x (LACA); see the
                        nRF93M1 release notes for the NCS version
                    </td>
                </tr>
            </tbody>
        </table>
        <p>
            Command syntax can differ between modem firmware versions, so check
            the AT command reference for the version on your device. Source:
            Nordic compatibility matrices, as of 2026-07.
        </p>
        <h5>HEX mode</h5>
        <p>
            Press <em>ASCII</em> on a row to switch it to <em>HEX</em>. The row
            is then sent as raw bytes without a line ending. Input such as{' '}
            <code>0x12 0x23</code>, <code>12 23</code> or <code>1223</code> is
            normalised to <code>12 23</code>.
        </p>
    </div>
);
