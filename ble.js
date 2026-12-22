/* Lecture expérimentale, sans dépendance, sur BMW F20 (CAN 11 bits, 500 kbit/s).
   Web Bluetooth ne parle pas le Bluetooth série classique. Sur l’iCar Pro 4.0,
   sélectionner IOS-Vlink dans le navigateur, y compris sur Android, si proposé.
   https://github.com/marius-coding/obd2_tool/blob/main/docs/BLE_CONNECTION.md
   https://github.com/a78c7/obd-ble-blackbox
   https://support.obdlink.com/support/solutions/articles/43000746707-obdlink-cx-adapter-notes
   https://www.csselectronics.com/pages/obd2-pid-table-on-board-diagnostics-j1979
   https://www.pgmfi.org/files/sae_obdii_j1979_200204.pdf (§ 6.3, ISO 15765-4)
   https://docs.kernel.org/networking/iso15765-2.html
*/
(function () {
  'use strict';
  const vgateService = 'e7810a71-73ae-499d-8c15-faa9aef0c3f2';
  const vgatePort = 'bef8d6c9-9c21-4c9e-b632-bd58c1009f9f';
  const vgate = [[vgateService, vgatePort, vgatePort], [0x18f0, 0x2af0, 0x2af1]];
  const cx = [[0xfff0, 0xfff1, 0xfff2]];
  const names = [
    'IOS-V', 'iOS-V', 'ios-v', 'Android-V', 'ANDROID-V', 'android-v',
    'iCar Pro', 'ICAR PRO', 'Vgate iCar Pro', 'VGATE ICAR PRO',
    'vLinker BM', 'vLinker MC', 'vLinker MS', 'VLinker BM', 'VLinker MC', 'VLinker MS',
    'OBDLink CX'
  ];
  // Ensemble fermé, aucune écriture arbitraire depuis l’interface ou le périphérique.
  // ATD rétablit les paramètres de travail. ATM0 désactive la mémorisation
  // avant l’essai temporaire ATTP6. ATH1 identifie les réponses du moteur.
  const setup = ['ATD', 'ATM0', 'ATTP6', 'ATCAF1', 'ATH1'];
  const pages = [0x00, 0x20, 0x40];
  // PID, clé, octets, diviseur, décalage. Pressions en bar absolu.
  const sensors = [
    [0x05, 'coolant', 1, 1, -40], [0x5c, 'oil', 1, 1, -40],
    [0x0c, 'rpm', 2, 4, 0], [0x0d, 'speed', 1, 1, 0],
    [0x0f, 'iat', 1, 1, -40], [0x33, 'ambient', 1, 100, 0],
    [0x0b, 'map', 1, 100, 0]
  ];
  const hex = n => n.toString(16).padStart(2, '0').toUpperCase();
  const pidRequest = pid => '01' + hex(pid);
  const liveCommands = new Set([...pages.map(pidRequest), ...sensors.map(([pid]) => pidRequest(pid))]);
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  let busy = false;

  // Le délai couvre toute l’opération, même si les notifications arrivent en continu.
  function bounded(signal, start, timeout = 12000) {
    return new Promise((resolve, reject) => {
      if (signal.aborted) return reject(signal.reason);
      let timer;
      function finish(callback, result) {
        clearTimeout(timer);
        signal.removeEventListener('abort', onAbort);
        callback(result);
      }
      const onAbort = () => finish(reject, signal.reason);
      signal.addEventListener('abort', onAbort, {once:true});
      if (timeout) timer = setTimeout(() => finish(reject,
        Error('Délai Bluetooth dépassé. Vérifie le contact et la disponibilité de l’adaptateur.')), timeout);
      try {
        Promise.resolve(start()).then(v => finish(resolve, v), e => finish(reject, e));
      } catch (e) { finish(reject, e); }
    });
  }

  async function ports(server, profiles, step) {
    for (const [serviceID, rxID, txID] of profiles) {
      try {
        const service = await step(() => server.getPrimaryService(serviceID));
        const rx = await step(() => service.getCharacteristic(rxID));
        const tx = rxID === txID ? rx : await step(() => service.getCharacteristic(txID));
        if (!(rx.properties.notify || rx.properties.indicate)) continue;
        if (tx.properties.write && tx.writeValueWithResponse)
          return {rx, write: bytes => tx.writeValueWithResponse(bytes)};
        if (tx.properties.writeWithoutResponse && tx.writeValueWithoutResponse)
          return {rx, write: bytes => tx.writeValueWithoutResponse(bytes)};
      } catch (e) {
        if (e.name !== 'NotFoundError') throw e;
      }
    }
    throw Error('Profil BLE incompatible. Sur un Vgate iCar Pro, cherche IOS-Vlink dans le navigateur.');
  }

  function vehicleValue(lines, pid, bytes) {
    const values = new Set();
    for (const line of lines) {
      if (line === 'NODATA' || line === 'SEARCHING...') continue;
      if (/^7E[9A-F][0-9A-F]+$/.test(line)) continue; // autre calculateur
      // Une seule trame ISO-TP. Vérifier adresse, longueur, mode, PID et données.
      // 78 = réponse en attente. 12 / 31 = lecture refusée. Le remplissage
      // CAN éventuel n'appartient pas au code et ne doit pas être interprété.
      if (/^7E8037F01(?:78|12|31)(?:[0-9A-F]{8})?$/.test(line)) continue;
      const prefix = '7E8' + hex(bytes + 2) + '41' + hex(pid);
      if (!line.startsWith(prefix) || !/^[0-9A-F]+$/.test(line) ||
          (line.length !== prefix.length + 2 * bytes && line.length !== 19))
        throw Error('Réponse OBD inattendue pour le PID ' + hex(pid) + '. Lecture interrompue.');
      values.add(parseInt(line.slice(prefix.length, prefix.length + 2 * bytes), 16));
    }
    if (values.size > 1) throw Error('Réponses OBD contradictoires. Lecture interrompue.');
    return values.size ? values.values().next().value : null;
  }

  // Réponse CAN à la lecture des défauts confirmés liés aux émissions.
  // Le Vgate assure le contrôle de flux ISO-TP. Aucun envoi de trame brute.
  // L'ELM fournit les lignes avec en-têtes (ATH1), avec ou sans bourrage CAN.
  function confirmedCodes(lines) {
    const invalid = () => Error('Réponse OBD 03 incomplète ou incohérente. Aucun résultat fiable.');
    const payload = [];
    let length = 0, sequence = 1;
    for (const line of lines) {
      if (!length && line === 'SEARCHING...') continue;
      if (line === 'NODATA') throw Error('Aucune réponse OBD 03. Vérifie le contact et le lecteur.');
      if (!/^7E[89A-F](?:[0-9A-F]{2}){2,8}$/.test(line)) throw invalid();
      if (!line.startsWith('7E8')) continue; // Ne pas mélanger les calculateurs.
      const frame = line.slice(3).match(/../g).map(s => parseInt(s,16));
      const pci = frame[0];
      let start = 1;
      if (!length) {
        if (pci === 3 && frame[1] === 0x7f && frame[2] === 3) {
          if (frame[3] === 0x78 && (frame.length === 4 || frame.length === 8)) continue;
          throw Error('Le calculateur moteur a refusé la lecture OBD 03.');
        }
        if (pci >= 2 && pci <= 7) {
          length = pci;
        } else if ((pci >>> 4) === 1 && frame.length === 8) {
          length = ((pci & 15) << 8) + frame[1];
          if (length < 8 || length > 512) throw invalid();
          start = 2;
        } else throw invalid();
      } else {
        if (payload.length >= length || pci !== (0x20 | sequence)) throw invalid();
        sequence = (sequence + 1) & 15;
      }
      const count = Math.min(8 - start, length - payload.length);
      if (frame.length !== start + count && frame.length !== 8) throw invalid();
      payload.push(...frame.slice(start, start + count));
    }
    if (!length) throw Error('Aucune réponse du moteur pour les défauts confirmés.');
    if (payload.length !== length || payload[0] !== 0x43 || length !== 2 + 2 * payload[1])
      throw invalid();
    const codes = new Set();
    for (let i=2; i<length; i+=2) {
      const a = payload[i], b = payload[i+1];
      const code = 'PCBU'[a >>> 6] + hex(a & 63) + hex(b);
      if ((a === 0 && b === 0) || codes.has(code)) throw invalid();
      codes.add(code);
    }
    return [...codes]; // [] exclusivement sur réponse moteur valide de contenu 43 00.
  }

  async function withAdapter(signal, codesOnly, operation) {
    if (signal.aborted) throw signal.reason;
    if (!globalThis.isSecureContext || !globalThis.navigator?.bluetooth?.requestDevice)
      throw Error('Web Bluetooth indisponible. Ouvre la page dans Chrome Android en HTTPS ou sur localhost.');
    if (busy) throw Error('Une connexion OBD Bluetooth est déjà en cours.');
    busy = true;
    const life = new AbortController();
    const step = (start, timeout) => bounded(life.signal, start, timeout);
    const stop = () => life.abort();
    const disconnected = () => life.abort(Error('Connexion Bluetooth à l’adaptateur interrompue.'));
    let device, rx, pending;
    function receive(event) {
      if (!pending) return;
      const chunk = event.target.value;
      if (chunk.byteLength + pending.text.length > pending.limit) {
        pending.reject(Error('Réponse Bluetooth trop longue.'));
        pending = null;
        return;
      }
      pending.text += decoder.decode(chunk);
      const end = pending.text.indexOf('>');
      if (end < 0) return;
      if (pending.text.slice(end + 1).trim()) pending.reject(Error('Réponse Bluetooth ambiguë.'));
      else pending.resolve(pending.text.slice(0, end));
      pending = null;
    }
    signal.addEventListener('abort', stop, {once:true});
    try {
      // Appel synchrone depuis le clic. Le navigateur impose son propre sélecteur.
      device = await step(() => navigator.bluetooth.requestDevice({
        filters:names.map(namePrefix => ({namePrefix})),
        optionalServices:[vgateService, 0x18f0, 0xfff0]
      }), 0);
      const name = device.name || '';
      const isCX = /^OBDLink CX\b/i.test(name);
      if (!isCX && !/^(?:(?:ios|android)-vlink|(?:vgate )?icar pro|vlinker (?:bm|mc|ms))\b/i.test(name))
        throw Error('Choisis un adaptateur OBD Bluetooth LE pris en charge.');
      if (!device.gatt) throw Error('Ce périphérique ne présente pas de service Bluetooth LE.');
      device.addEventListener('gattserverdisconnected', disconnected);
      const server = await step(() => device.gatt.connect());
      const port = await ports(server, isCX ? cx : vgate, step);
      rx = port.rx;
      rx.addEventListener('characteristicvaluechanged', receive);
      await step(() => rx.startNotifications(), 30000);

      let first = true;
      async function exchange(command) {
        if (command !== 'ATI' && !setup.includes(command) &&
            !(codesOnly ? command === '03' : liveCommands.has(command)))
          throw Error('Lecture non autorisée.');
        // Une seule commande en vol, jamais de relance automatique.
        if (!first) await step(() => new Promise(resolve => setTimeout(resolve, 320)), 0);
        first = false;
        const text = await step(async () => {
          const response = new Promise((resolve, reject) => {
            pending = {resolve, reject, text:'', limit:command === '03' ? 4096 : 1024};
          });
          const written = port.write(encoder.encode(command + '\r'));
          return (await Promise.all([response, written]))[0];
        }, 3500);
        return text.toUpperCase().split(/[\r\n]+/).map(s => s.replace(/[ \t]/g, ''))
          .filter(s => s && s !== command);
      }
      const id = await exchange('ATI');
      if (!id.some(s => /^(?:ELM32[79]|OBDLINK|STN\d+|VGATE|VLINKER)/.test(s)))
        throw Error('L’adaptateur ne répond pas comme un lecteur OBD compatible.');
      for (const command of setup) {
        const lines = await exchange(command);
        if (lines.length !== 1 || lines[0] !== 'OK')
          throw Error('Initialisation temporaire de l’adaptateur refusée (' + command + ').');
      }
      const result = await operation(exchange, life.signal);
      if (life.signal.aborted) throw life.signal.reason;
      return result;
    } catch (e) {
      if (signal.aborted) throw signal.reason;
      if (e.name === 'NotFoundError') throw Error('Aucun adaptateur BLE sélectionné.');
      if (e.name === 'NetworkError') throw Error('Connexion BLE impossible. Ferme les autres applications OBD et vérifie l’appairage.');
      throw e;
    } finally {
      signal.removeEventListener('abort', stop);
      pending = null;
      rx?.removeEventListener('characteristicvaluechanged', receive);
      device?.removeEventListener('gattserverdisconnected', disconnected);
      // Déconnexion explicite, y compris en cours de connexion et d’abonnement.
      try { device?.gatt?.disconnect(); } catch { /* liaison déjà coupée */ }
      busy = false;
    }
  }

  // Appeler directement depuis un clic, à l’arrêt, contact mis, hors session
  // de mesures. En cas d’annulation, de silence ou de réponse ambiguë, la
  // promesse est rejetée. Les codes BMW étendus ne font pas partie du service.
  function readCodes({signal}) {
    return withAdapter(signal, true, async exchange => confirmedCodes(await exchange('03')));
  }

  async function run({signal, onData}) {
    if (signal.aborted) return;
    if (typeof onData !== 'function') throw TypeError('Récepteur de mesures manquant.');
    try {
      await withAdapter(signal, false, async (exchange, lifetime) => {
        const read = async (pid, size) => vehicleValue(await exchange(pidRequest(pid)), pid, size);
        const supported = new Set();
        for (const base of pages) {
          if (base && !supported.has(base)) break;
          const bits = await read(base, 4);
          if (bits === null) break;
          for (let i = 1; i <= 32; i++) if ((bits >>> (32 - i)) & 1) supported.add(base + i);
        }
        const active = new Set(sensors.filter(([pid]) => supported.has(pid)));
        while (active.size) {
          for (const sensor of active) {
            const [pid, key, size, divisor, offset] = sensor;
            const value = await read(pid, size);
            if (lifetime.aborted) throw lifetime.reason;
            if (value === null) active.delete(sensor);
            else onData({[key]:value / divisor + offset});
          }
        }
        throw Error('Aucune mesure moteur disponible en mode OBD 01. Vérifie le contact.');
      });
    } catch (e) {
      if (!signal.aborted) throw e;
    }
  }
  globalThis.BleObd = Object.freeze({run,readCodes});
})();
