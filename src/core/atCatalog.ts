/*
 * SPDX-License-Identifier: LicenseRef-Nordic-4-Clause
 */
/*
 * AT command lists for the nRF91 Series modem firmware.
 *
 * Curated from Nordic's AT command references on docs.nordicsemi.com:
 *   - nRF91x1 Cellular AT Commands (nRF9131, nRF9151, nRF9161)
 *   - nRF9160 AT Commands
 *   - nRF93M1 Cellular AT Commands (LTE Cat 1 bis module)
 * It is a starting set of commonly used commands, not the complete reference. Commands that exist
 * only in one family are tagged; syntax can differ between modem firmware versions, so check the
 * reference for the version on your device.
 */

import yaml from 'js-yaml';

/* 'nrf5' is not a modem: the nRF5x Series (nRF52 / nRF53 / nRF54) with the Radio test shell commands. */
export type ModemFamily = 'nrf9160' | 'nrf91x1' | 'nrf93m1' | 'nrf5';
export type FamilySetting = 'auto' | ModemFamily;

export const FAMILY_LABEL: Record<ModemFamily, string> = {
    nrf9160: 'nRF9160',
    nrf91x1: 'nRF91x1 (nRF9131 / nRF9151 / nRF9161)',
    nrf93m1: 'nRF93M1',
    nrf5: 'nRF5x Series',
};

export const REFERENCE_URL: Record<ModemFamily, string> = {
    nrf9160:
        'https://docs.nordicsemi.com/bundle/ref_at_commands/page/REF/at_commands/intro_nrf9160.html',
    nrf91x1:
        'https://docs.nordicsemi.com/bundle/ref_at_commands_nrf91x1/page/REF/at_commands/intro_nrf91x1.html',
    nrf93m1:
        'https://docs.nordicsemi.com/r/bundle/ref_at_commands_nrf93m1/page/ref/at_commands_93/intro.html',
    nrf5: 'https://docs.nordicsemi.com/bundle/ncs-latest/page/nrf/samples/peripheral/radio_test/README.html',
};

export interface AtEntry {
    /* Text to send, without line ending. */
    text: string;
    description: string;
    category: string;
    /* Seconds to wait after the command in a sequential send. */
    wait?: number;
    /* Only for these families; all of them when omitted. */
    only?: ModemFamily[];
}

export const CATEGORIES = [
    'General',
    'Functional mode',
    'System & bands',
    'Registration',
    'Signal & cell',
    'Power saving',
    'PDN / data',
    'SIM',
    'GNSS',
    'Notifications',
    'Cloud',
    'Radio test',
    'Wi-Fi Radio test',
] as const;

const e = (
    category: (typeof CATEGORIES)[number],
    text: string,
    description: string,
    extra: Pick<AtEntry, 'wait' | 'only'> = {}
): AtEntry => ({ category, text, description, ...extra });

export const AT_COMMANDS: AtEntry[] = [
    // --- General ---
    e('General', 'AT', 'Check that the modem answers'),
    e('General', 'AT+CGMI', 'Manufacturer identification'),
    e('General', 'AT+CGMM', 'Model identification'),
    e('General', 'AT+CGMR', 'Modem firmware revision'),
    e(
        'General',
        'AT%SHORTSWVER',
        'Short software identification, for example nrf91x1_2.0.0'
    ),
    e('General', 'AT%HWVERSION', 'Hardware identification'),
    e('General', 'AT+CGSN=1', 'IMEI'),
    e('General', 'AT%XMODEMUUID', 'Modem build UUID'),
    e('General', 'AT+CMEE=1', 'Report errors as numeric +CME ERROR codes'),
    e('General', 'AT+CCLK?', 'Read the clock (set by the network)'),

    // --- Functional mode ---
    e('Functional mode', 'AT+CFUN?', 'Read the functional mode'),
    e('Functional mode', 'AT+CFUN=?', 'List supported functional modes'),
    e(
        'Functional mode',
        'AT+CFUN=0',
        'Minimum functionality: RF off. Also stores settings to NVM',
        { wait: 2 }
    ),
    e(
        'Functional mode',
        'AT+CFUN=1',
        'Full functionality: registers according to %XSYSTEMMODE',
        { wait: 2 }
    ),
    e(
        'Functional mode',
        'AT+CFUN=2',
        'Receive only (no TX), e.g. for %NCELLMEAS and %CONEVAL',
        { wait: 2 }
    ),
    e('Functional mode', 'AT+CFUN=4', 'Flight mode: RF off', { wait: 2 }),
    e('Functional mode', 'AT+CFUN=20', 'Deactivate LTE, keep GNSS running'),
    e('Functional mode', 'AT+CFUN=21', 'Activate LTE, GNSS unchanged', {
        wait: 2,
    }),
    e('Functional mode', 'AT+CFUN=30', 'Deactivate GNSS, keep LTE running'),
    e('Functional mode', 'AT+CFUN=31', 'Activate GNSS, LTE unchanged'),
    e('Functional mode', 'AT+CFUN=40', 'Deactivate UICC'),
    e('Functional mode', 'AT+CFUN=41', 'Activate UICC'),

    // --- System & bands ---
    e('System & bands', 'AT%XSYSTEMMODE?', 'Read system modes'),
    e(
        'System & bands',
        'AT%XSYSTEMMODE=1,0,0,0',
        'LTE-M only (set before +CFUN=1)'
    ),
    e(
        'System & bands',
        'AT%XSYSTEMMODE=0,1,0,0',
        'NB-IoT only (set before +CFUN=1)'
    ),
    e(
        'System & bands',
        'AT%XSYSTEMMODE=1,1,0,0',
        'LTE-M and NB-IoT, no preference'
    ),
    e('System & bands', 'AT%XSYSTEMMODE=1,0,1,0', 'LTE-M and GNSS'),
    e('System & bands', 'AT%XSYSTEMMODE=0,1,1,0', 'NB-IoT and GNSS'),
    e('System & bands', 'AT%XSYSTEMMODE=1,1,1,0', 'LTE-M, NB-IoT and GNSS'),
    e('System & bands', 'AT%XBANDLOCK?', 'Read band locks'),
    e('System & bands', 'AT%XBANDLOCK=0', 'Remove band locks'),
    e(
        'System & bands',
        'AT%XBANDLOCK=2,"1000"',
        'Runtime lock to band 4 (bit string, LSB is band 1)'
    ),
    e(
        'System & bands',
        'AT%XBANDLOCK=2,"1000000001000"',
        'Runtime lock to bands 4 and 13'
    ),
    e(
        'System & bands',
        'AT%XBANDLOCK=1,"1000"',
        'Permanent lock to band 4 (stored to NVM)'
    ),
    e('System & bands', 'AT%XCBAND', 'Current band'),
    e('System & bands', 'AT%XCBAND=?', 'List supported bands'),

    // --- Registration ---
    e(
        'Registration',
        'AT+CEREG=2',
        'Subscribe to registration notifications (level 2)'
    ),
    e(
        'Registration',
        'AT+CEREG=5',
        'Subscribe with PSM and TAU values (level 5)'
    ),
    e('Registration', 'AT+CEREG?', 'Read registration status'),
    e('Registration', 'AT+COPS?', 'Read the selected network'),
    e('Registration', 'AT+COPS=0', 'Automatic network selection', { wait: 2 }),
    e(
        'Registration',
        'AT+COPS=1,2,"24407"',
        'Manual selection of PLMN 24407 (example)',
        { wait: 2 }
    ),
    e('Registration', 'AT+COPS=2', 'Deregister from the network', { wait: 2 }),
    e(
        'Registration',
        'AT+COPS=?',
        'Scan for available networks (can take minutes)',
        { wait: 60 }
    ),
    e(
        'Registration',
        'AT+CNEC=24',
        'Notify about network error codes (ESM and EMM)'
    ),

    // --- Signal & cell ---
    e(
        'Signal & cell',
        'AT%XMONITOR',
        'Modem parameters: registration, operator, cell, band, RSRP, SNR'
    ),
    e('Signal & cell', 'AT+CESQ', 'Extended signal quality'),
    e(
        'Signal & cell',
        'AT%CESQ=1',
        'Subscribe to signal quality notifications'
    ),
    e(
        'Signal & cell',
        'AT%XSNRSQ=1',
        'Subscribe to SNR signal quality notifications'
    ),
    e('Signal & cell', 'AT%NCELLMEAS', 'Neighboring cell measurement', {
        wait: 5,
    }),
    e('Signal & cell', 'AT%CONEVAL', 'Evaluate connection parameters', {
        wait: 5,
    }),
    e('Signal & cell', 'AT%XVBAT', 'Battery voltage'),
    e(
        'Signal & cell',
        'AT%XTEMP=1',
        'Subscribe to internal temperature notifications'
    ),

    // --- Power saving ---
    e('Power saving', 'AT+CPSMS?', 'Read PSM settings'),
    e(
        'Power saving',
        'AT+CPSMS=1,"","","10101010","00100001"',
        'Enable PSM: TAU 10 minutes, active time 1 minute'
    ),
    e('Power saving', 'AT+CPSMS=0', 'Disable PSM'),
    e(
        'Power saving',
        'AT+CPSMS=',
        'Disable PSM and reset the timers to default'
    ),
    e('Power saving', 'AT+CEDRXS?', 'Read eDRX settings'),
    e(
        'Power saving',
        'AT+CEDRXS=2,4,"1000"',
        'Enable eDRX for LTE-M (163.84 s) with notification'
    ),
    e(
        'Power saving',
        'AT+CEDRXS=2,5,"0101"',
        'Enable eDRX for NB-IoT (81.92 s) with notification'
    ),
    e('Power saving', 'AT+CEDRXS=0', 'Disable eDRX'),
    e('Power saving', 'AT+CEDRXRDP', 'Read the eDRX values in use'),

    // --- PDN / data ---
    e('PDN / data', 'AT+CGDCONT?', 'Read PDP contexts'),
    e(
        'PDN / data',
        'AT+CGDCONT=0,"IP","apn.example.com"',
        'Set the APN of context 0 (example, replace the APN)'
    ),
    e('PDN / data', 'AT+CGACT?', 'Read PDP context activation'),
    e('PDN / data', 'AT+CGPADDR', 'Read the PDP address'),
    e('PDN / data', 'AT+CGEREP=1', 'Subscribe to packet domain events'),
    e('PDN / data', 'AT+CSCON=1', 'Subscribe to signaling connection status'),

    // --- SIM ---
    e('SIM', 'AT+CIMI', 'IMSI'),
    e('SIM', 'AT%XICCID', 'ICCID of the SIM'),
    e('SIM', 'AT+CPIN?', 'PIN status'),
    e('SIM', 'AT%XSIM=1', 'Subscribe to UICC state notifications'),
    e('SIM', 'AT%XSIM?', 'Read the UICC state'),
    e('SIM', 'AT%CMNG=1', 'List stored credentials'),

    // --- GNSS ---
    e(
        'GNSS',
        'AT%XCOEX0=1,1,1570,1580',
        'Control the COEX0 pin for an external GNSS LNA (1570-1580 MHz)',
        { only: ['nrf9160'] }
    ),
    e(
        'GNSS',
        'AT%XCOEX0=1,1,1565,1586',
        'COEX0 for the GNSS LNA, as used for the nRF9151 DK on-board antenna',
        { only: ['nrf91x1'] }
    ),
    e('GNSS', 'AT%XCOEX0', 'Delete the COEX0 configuration'),

    // --- Notifications ---
    e('Notifications', 'AT%MDMEV=1', 'Subscribe to modem domain events', {
        only: ['nrf91x1'],
    }),
    e(
        'Notifications',
        'AT%XRAI=1',
        'Release assistance indication (nRF9160 syntax)',
        { only: ['nrf9160'] }
    ),
    e('Notifications', 'AT%XOPERID', 'Operator ID', { only: ['nrf9160'] }),

    // --- nRF93M1 only (module boots at CFUN=0 and does not attach by itself) ---
    e('General', 'ATE', 'Command echo on/off (ATE0 / ATE1)', {
        only: ['nrf93m1'],
    }),
    e('General', 'AT+CLAC', 'List the AT commands this firmware supports', {
        only: ['nrf93m1'],
    }),
    e(
        'Functional mode',
        'AT%MODEMCFG="CfunInit",,',
        'Boot functional mode (module starts at CFUN=0); fill in the value, see the reference',
        { only: ['nrf93m1'] }
    ),
    e(
        'Cloud',
        'AT%DEVICEUUID',
        'Device UUID, used as the device ID in nRF Cloud',
        {
            only: ['nrf93m1'],
        }
    ),
    e('Cloud', 'AT%CLOUDACCESSKEY', 'Device public key (P-256, Base64 DER)', {
        only: ['nrf93m1'],
    }),
    e(
        'Cloud',
        'AT%REGJWT',
        'Registration JWT for nRF Cloud onboarding (FW 1.5+)',
        {
            only: ['nrf93m1'],
        }
    ),
    e('Cloud', 'AT%JWT', 'Short-lived authentication JWT for the cloud APIs', {
        only: ['nrf93m1'],
    }),
];

/* Standard 3GPP / basic commands of the lists above that the nRF93M1 shares; the % commands differ. */
const COMMON_93 = new Set([
    'AT',
    'AT+CGMI',
    'AT+CGMM',
    'AT+CGMR',
    'AT+CGSN=1',
    'AT+CMEE=1',
    'AT+CCLK?',
    'AT+CFUN?',
    'AT+CFUN=0',
    'AT+CFUN=1',
    'AT+CFUN=4',
    'AT+CEREG=2',
    'AT+CEREG=5',
    'AT+CEREG?',
    'AT+COPS?',
    'AT+COPS=0',
    'AT+COPS=2',
    'AT+COPS=?',
    'AT+CESQ',
    'AT+CPSMS?',
    'AT+CPSMS=0',
    'AT+CEDRXS?',
    'AT+CEDRXS=0',
    'AT+CGDCONT?',
    'AT+CGACT?',
    'AT+CGPADDR',
    'AT+CGEREP=1',
    'AT+CSCON=1',
    'AT+CIMI',
    'AT+CPIN?',
]);

/*
 * nRF Connect board versions (PCA numbers) of the nRF91 Series boards, as in the shared device info.
 */
const BOARD_FAMILY: Record<string, ModemFamily> = {
    PCA10090: 'nrf9160', // nRF9160 DK
    PCA20035: 'nrf9160', // Nordic Thingy:91
    PCA10153: 'nrf91x1', // nRF9161 DK
    PCA10171: 'nrf91x1', // nRF9151 DK
    PCA20049: 'nrf91x1', // Nordic Thingy:91 X
    PCA10165: 'nrf91x1', // nRF9131 EK
    PCA10232: 'nrf93m1', // nRF93M1 DK
};

export const familyFromBoard = (
    boardVersion?: string
): ModemFamily | undefined =>
    boardVersion ? BOARD_FAMILY[boardVersion.toUpperCase()] : undefined;

/*
 * Shell commands of the Radio test sample (nRF Connect SDK, samples/peripheral/radio_test), used to
 * test the radio of the nRF5x Series. They are typed into the shell of the device that runs the
 * sample, so they are not AT commands and have their own list.
 */
const rf = (text: string, description: string): AtEntry =>
    e('Radio test', text, description);

export const RADIO_TEST_COMMANDS: AtEntry[] = [
    rf('parameters_print', 'Print the current radio parameters'),
    rf('data_rate ble_1Mbit', 'Data rate: Bluetooth LE 1 Mbit/s'),
    rf('data_rate ble_2Mbit', 'Data rate: Bluetooth LE 2 Mbit/s'),
    rf('data_rate ieee802154_250Kbit', 'Data rate: IEEE 802.15.4 250 kbit/s'),
    rf('transmit_pattern pattern_random', 'TX pattern: random data'),
    rf('transmit_pattern pattern_11110000', 'TX pattern: 0xF0'),
    rf('start_channel 2', 'Channel 2402 MHz (offset from 2400 MHz): low'),
    rf('start_channel 40', 'Channel 2440 MHz (offset from 2400 MHz): mid'),
    rf('start_channel 80', 'Channel 2480 MHz (offset from 2400 MHz): high'),
    rf('end_channel 60', 'Last channel of a sweep (offset from 2400 MHz)'),
    rf('time_on_channel 50', 'Time on each channel of a sweep, in ms (1-99)'),
    rf('output_power', 'Set the output power (add the level)'),
    rf('toggle_dcdc_state', 'Toggle the DC/DC converter'),
    rf('start_tx_carrier', 'Start the unmodulated TX carrier'),
    rf(
        'start_tx_modulated_carrier',
        'Start the modulated TX carrier (continuous)'
    ),
    rf(
        'start_tx_modulated_carrier 10000',
        'Transmit 10000 packets (for a PER measurement)'
    ),
    rf('start_duty_cycle_modulated_tx 50', 'Modulated TX with 50 % duty cycle'),
    rf('start_tx_sweep', 'Start the TX sweep'),
    rf('start_rx', 'Start RX (continuous)'),
    rf('start_rx_sweep', 'Start the RX sweep'),
    rf('print_rx', 'Print the received payload and packet count'),
    rf('cancel', 'Stop the sweep or the carrier'),
];

/*
 * Shell commands of the Wi-Fi Radio test sample (samples/wifi/radio_test, nRF70 Series). The order
 * matters: init first, then the TX parameters, tx 1 last. Examples are those of the sample's
 * documentation; with nRF71 init also takes the band (init 0 11).
 */
const wifi = (text: string, description: string): AtEntry =>
    e('Wi-Fi Radio test', text, description);

export const WIFI_RADIO_TEST_COMMANDS: AtEntry[] = [
    wifi('wifi_radio_test show_config', 'Show the current configuration'),
    wifi('wifi_radio_test set_defaults', 'Reset all parameters to default'),
    wifi('wifi_radio_test init 11', 'Initialise on channel 11 (2.4 GHz)'),
    wifi('wifi_radio_test init 1', 'Initialise on channel 1 (2.4 GHz)'),
    wifi('wifi_radio_test init 36', 'Initialise on channel 36 (5 GHz)'),
    wifi('wifi_radio_test init 40', 'Initialise on channel 40 (5 GHz)'),
    wifi(
        'wifi_radio_test tx_pkt_tput_mode 0',
        'Frame format: legacy (11a/b/g)'
    ),
    wifi('wifi_radio_test tx_pkt_tput_mode 1', 'Frame format: HT (11n)'),
    wifi('wifi_radio_test tx_pkt_tput_mode 2', 'Frame format: VHT (11ac)'),
    wifi('wifi_radio_test tx_pkt_tput_mode 3', 'Frame format: HE SU (11ax)'),
    wifi('wifi_radio_test tx_pkt_preamble 0', 'Long preamble'),
    wifi('wifi_radio_test tx_pkt_rate 1', 'Legacy rate 1 Mbps (DSSS)'),
    wifi('wifi_radio_test tx_pkt_rate 6', 'Legacy rate 6 Mbps (OFDM)'),
    wifi('wifi_radio_test tx_pkt_rate 54', 'Legacy rate 54 Mbps (OFDM)'),
    wifi('wifi_radio_test tx_pkt_mcs 7', 'MCS index 7 (HT / VHT / HE)'),
    wifi('wifi_radio_test tx_pkt_len 1024', 'Packet length 1024 bytes'),
    wifi('wifi_radio_test tx_pkt_len 4000', 'Packet length 4000 bytes'),
    wifi('wifi_radio_test tx_pkt_gap 200', 'Gap between packets: 200 us'),
    wifi('wifi_radio_test tx_pkt_num -1', 'Transmit packets without end'),
    wifi('wifi_radio_test tx_pkt_sgi 0', 'Long guard interval'),
    wifi(
        'wifi_radio_test bypass_reg_domain 1',
        'Bypass the regulatory domain limits'
    ),
    wifi(
        'wifi_radio_test tx_power',
        'Set the TX power in dBm (0-24, add the value)'
    ),
    wifi('wifi_radio_test he_ltf 2', 'HE LTF 4x'),
    wifi('wifi_radio_test he_gi 2', 'HE guard interval 3.2 us'),
    wifi('wifi_radio_test tx 1', 'Start the transmission'),
    wifi('wifi_radio_test tx 0', 'Stop the transmission'),
    wifi('wifi_radio_test rx 1', 'Start receiving'),
    wifi('wifi_radio_test rx 0', 'Stop receiving'),
    wifi('wifi_radio_test get_stats', 'Show the RX statistics'),
];

export const commandsFor = (family: ModemFamily) =>
    family === 'nrf5'
        ? [...RADIO_TEST_COMMANDS, ...WIFI_RADIO_TEST_COMMANDS]
        : commandsForModem(family);

const commandsForModem = (family: ModemFamily) =>
    AT_COMMANDS.filter(c => {
        if (family === 'nrf93m1')
            return c.only ? c.only.includes(family) : COMMON_93.has(c.text);
        return !c.only || c.only.includes(family);
    });

export interface CustomInput {
    text: string;
    description: string;
    group?: string;
}

/*
 * Reads custom AT commands from a file's text.
 *  - .yaml / .yml / .json: a list of strings or { text, description } objects (or { commands: [...] }).
 *  - anything else (.txt): one command per line, an optional description and group after a Tab each; lines starting
 *    with # are comments.
 */
export const parseCustomCommands = (
    content: string,
    fileName: string
): CustomInput[] => {
    const out: CustomInput[] = [];
    const add = (text: unknown, description: unknown, group?: unknown) => {
        if (typeof text !== 'string' || !text.trim()) return;
        const g = typeof group === 'string' ? group.trim() : '';
        out.push({
            text: text.trim(),
            description:
                typeof description === 'string' ? description.trim() : '',
            ...(g && { group: g }),
        });
    };

    if (/\.(ya?ml|json)$/i.test(fileName)) {
        const data = yaml.load(content) as unknown;
        const list = Array.isArray(data)
            ? data
            : (data as { commands?: unknown })?.commands;
        if (!Array.isArray(list))
            throw new Error(
                'The file must contain a list of commands (or { commands: [...] })'
            );
        list.forEach(item => {
            if (typeof item === 'string') add(item, '');
            else if (item && typeof item === 'object') {
                const o = item as Record<string, unknown>;
                add(o.text ?? o.command, o.description, o.group);
            }
        });
    } else {
        content.split(/\r?\n/).forEach(line => {
            if (line.trimStart().startsWith('#')) return;
            const [text, description, group] = line.split('\t');
            add(text, description, group);
        });
    }
    return out;
};
