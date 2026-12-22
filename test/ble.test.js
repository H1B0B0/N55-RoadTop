'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require.resolve('../ble.js'),'utf8');
const service = 'e7810a71-73ae-499d-8c15-faa9aef0c3f2';
const serial = 'bef8d6c9-9c21-4c9e-b632-bd58c1009f9f';
const init = ['ATI','ATD','ATM0','ATTP6','ATCAF1','ATH1'];
const replies = {
  ATI:'ELM327 v2.3', ATD:'OK', ATM0:'OK', ATTP6:'OK', ATCAF1:'OK', ATH1:'OK',
  '0100':'SEARCHING...\r7E9 06 41 00 FF FF FF FF\r7E8 06 41 00 08 3A 00 01',
  '0120':'7e8 06 41 20 00 00 20 01', '0140':'7E806414000000010',
  '0105':'7E8 03 41 05 82', '015C':'7E8 03 41 5C 8F 00 00 00 00',
  '010C':'7E8 04 41 0C 0F A1', '010D':'7E8 03 41 0D 00',
  '010F':'7E8 03 41 0F 25', '0133':'7E8 03 41 33 65', '010B':'7E8 03 41 0B 92'
};

function bench({name='IOS-Vlink', layout=[service,serial,serial], override={}, noAck=false,
                secure=true, picker, onWrite}={}) {
  const commands = [], data = [], intervals = [];
  const controller = new AbortController();
  const [id, input, output] = layout;
  const device = Object.assign(new EventTarget(), {name});
  const rx = Object.assign(new EventTarget(), {
    properties:{notify:true},
    async startNotifications(){ this.started = true; }
  });
  const tx = input === output ? rx : {properties:{}};
  const method = noAck ? 'writeValueWithoutResponse' : 'writeValueWithResponse';
  tx.properties[noAck ? 'writeWithoutResponse' : 'write'] = true;
  tx[method] = async bytes => {
    assert.ok(rx.started);
    const request = new TextDecoder().decode(bytes);
    assert.match(request,/^[A-Z0-9]+\r$/);
    const command = request.trim();
    commands.push(command);
    onWrite?.(command, controller, device);
    const answer = {...replies, ...override}[command];
    assert.notEqual(answer, undefined, 'Unexpected command ' + command);
    if (answer === null) return;
    const message = request + answer + '\r\n>';
    // Notifications synchrones, même avant l’acquittement. Respecter les décalages DataView.
    for (let i=0; i<message.length; i+=4) {
      const part = Buffer.from('!' + message.slice(i,i+4) + '?');
      rx.value = new DataView(part.buffer, part.byteOffset+1,part.length-2);
      rx.dispatchEvent(new Event('characteristicvaluechanged'));
    }
  };
  device.gatt = {
    attempts:0, closed:0,
    async connect(){ this.attempts++; return this; },
    disconnect(){ this.closed++; },
    async getPrimaryService(uuid){
      if (uuid !== id) throw new DOMException('service', 'NotFoundError');
      return {async getCharacteristic(c){
        if (c === input) return rx;
        assert.equal(c,output); return tx;
      }};
    }
  };
  const chooser = [];
  const ctx = {
    isSecureContext:secure, TextEncoder, TextDecoder, AbortController,
    navigator:{bluetooth:{requestDevice(options) {
      chooser.push(options);
      return picker ? picker() : Promise.resolve(device);
    }}},
    // Horloge accélérée. Chaque intervalle demandé est conservé pour vérification.
    setTimeout(cb, ms) {
      if (ms < 1000) { intervals.push(ms); return setTimeout(cb,0); }
      return setTimeout(cb,100);
    },
    clearTimeout
  };
  vm.runInNewContext(source,ctx);
  const run = (count=1) => ctx.BleObd.run({signal:controller.signal, onData(point){
    data.push({...point});
    if (data.length === count) controller.abort();
  }});
  const readCodes = () => ctx.BleObd.readCodes({signal:controller.signal});
  return {run,readCodes,commands,intervals,device,chooser,controller,data};
}

test('iCar Pro BLE 4.0 • IOS-Vlink • un seul port, trames fragmentées et unités',async () => {
  const b = bench({noAck:true});
  const running = b.run(7);
  assert.equal(b.chooser.length,1); // activation immédiate par le clic
  const options = b.chooser[0];
  assert.ok(!options.acceptAllDevices);
  assert.ok(options.filters.some(f => b.device.name.startsWith(f.namePrefix)));
  assert.ok(options.optionalServices.includes(service));
  await running;
  assert.deepEqual(b.commands,[...init,'0100','0120','0140','0105','015C','010C','010D','010F','0133','010B']);
  assert.deepEqual(b.data,[{coolant:90},{oil:103},{rpm:1000.25},{speed:0},{iat:-3},{ambient:1.01},{map:1.46}]);
  assert.equal(b.intervals.length,b.commands.length-1);
  assert.ok(b.intervals.every(n => n >= 300));
  assert.equal(b.device.gatt.closed,1);
});

for (const [name,layout] of [
  ['iCar Pro',[0x18f0,0x2af0,0x2af1]], ['Android-Vlink',[service,serial,serial]],
  ['vLinker BM-iOS',[0x18f0,0x2af0,0x2af1]], ['vLinker MC-IOS',[service,serial,serial]],
  ['OBDLink CX',[0xfff0,0xfff1,0xfff2]]
]) {
  test(name + ' • seuls les PID annoncés sont interrogés', async () => {
    const b = bench({name,layout,override:{'0100':'7E806410008000000'}});
    await b.run(2);
    assert.ok(b.chooser[0].filters.some(f => name.startsWith(f.namePrefix)));
    assert.deepEqual(b.commands,[...init,'0100','0105','0105']);
    assert.deepEqual(b.data,[{coolant:90},{coolant:90}]);
  });
}

test('refus du capteur et page optionnelle absente',async () => {
  const b = bench({override:{'0100':'7E806410008100001','0120':'NO DATA',
    '0105':'7E8037F0131AAAAAAAA','010C':'7E8037F0178\r7E8 04 41 0C 0F A1'}});
  await b.run(2);
  assert.deepEqual(b.commands,[...init,'0100','0120','0105','010C','010C']);
  assert.deepEqual(b.data,[{rpm:1000.25},{rpm:1000.25}]);
});

test('aucune valeur inventée si la trame est incorrecte, absente ou contradictoire',async () => {
  for (const bad of ['7E803410D43','7E8034105','7E903410512','7E803410511\r7E803410512',
                      '7E8034105XZ','NO DATA','7E803410515>other','A'.repeat(1025)]) {
    const b = bench({override:{'0100':'7E806410008000000','0105':bad}});
    await assert.rejects(b.run());
    assert.deepEqual(b.data,[]);
    assert.equal(b.device.gatt.closed,1);
  }
});

test('aucune lecture moteur si le lecteur ou le protocole est incompatible',async () => {
  for (const opts of [{name:'Android-Vision'}, {layout:[0x1234,0x11,0x22]},
    {override:{ATI:'?'}}, {override:{ATM0:'?'}}, {override:{ATTP6:'?'}}]) {
    const b = bench(opts);
    await assert.rejects(b.run());
    assert.ok(b.commands.every(c => init.includes(c)));
    if (opts.layout || opts.name) assert.equal(b.commands.length,0);
  }
  const b = bench({secure:false});
  await assert.rejects(b.run(),/HTTPS/);
  assert.equal(b.chooser.length,0);
});

test('annulation avant et pendant le sélecteur, aucun démarrage tardif',async () => {
  let choose;
  const b = bench({picker:() => new Promise(resolve => {choose=resolve;})});
  const running = b.run();
  await assert.rejects(b.run(),/en cours/);
  b.controller.abort();
  await running;
  choose(b.device);
  await b.run();
  assert.equal(b.device.gatt.attempts,0);
  assert.equal(b.chooser.length,1);
});

test('annulation, perte du périphérique et délai dépassé interrompent la lecture',async () => {
  for (const mode of ['abort','disconnect','timeout']) {
    const b = bench({override:{'0100':null},onWrite(cmd, controller, device){
      if (cmd !== '0100') return;
      if (mode === 'abort') controller.abort();
      if (mode === 'disconnect') device.dispatchEvent(new Event('gattserverdisconnected'));
    }});
    if (mode === 'abort') await b.run();
    else await assert.rejects(b.run(), mode === 'timeout' ? /Délai/ : /interrompue/);
    assert.deepEqual(b.commands,[...init,'0100']);
    assert.deepEqual(b.data,[]);
    assert.equal(b.device.gatt.closed,1);
  }
});

// Exemples CAN entièrement simulés. Le banc reproduit des notifications BLE
// fragmentées. Il ne valide ni le véhicule, ni l’appairage réel du téléphone.
test('03 • réponse moteur explicite pour zéro défaut, codes simples et bourrage', async () => {
  for (const [response, expected] of [
    ['7E8 02 43 00', []],
    ['7E8 02 43 00 AA AA AA AA AA', []],
    ['7E8 04 43 01 03 01', ['P0301']],
    ['7e80643020171c12300', ['P0171','U0123']],
    ['SEARCHING...\r7E8 03 7F 03 78\r7E9 02 43 00\r7E8 04 43 01 0A 24', ['P0A24']]
  ]) {
    const b = bench({noAck:true, override:{'03':response}});
    const result = b.readCodes();
    assert.equal(b.chooser.length,1);
    assert.deepEqual(Array.from(await result),expected);
    assert.deepEqual(b.commands,[...init,'03']);
    assert.ok(b.intervals.every(n => n >= 300));
    assert.equal(b.device.gatt.closed,1);
  }
});

test('03 • ISO-TP multi-trame, familles P/C/B/U, autre calculateur intercalé',async () => {
  const b = bench({override:{'03':[
    '7E8 10 0E 43 06 01 43 01 96',
    '7EA 04 43 01 03 03',
    '7E8 21 02 34 52 43 80 AB C0',
    '7E8 22 DE AA AA AA AA AA AA'
  ].join('\r')}});
  assert.deepEqual(Array.from(await b.readCodes()),['P0143','P0196','P0234','C1243','B00AB','U00DE']);
  assert.deepEqual(b.commands,[...init,'03']);
  assert.equal(b.device.gatt.closed,1);
});

test('03 • séquence ISO-TP sur quatre bits et longueur maximale annoncée',async () => {
  const hex = byte => byte.toString(16).padStart(2,'0');
  const codes = Array.from({length:255},(_,i) => hex(i+1));
  const payload = ['43','FF',...codes.flatMap(code => ['00', code])];
  const frames = ['7E8 12 00 ' + payload.splice(0,6).join(' ')];
  while (payload.length) frames.push('7E8 ' + hex(0x20 | (frames.length & 15)) + ' ' + payload.splice(0,7).join(' '));
  const b = bench({override:{'03':frames.join('\r')}});
  assert.deepEqual(Array.from(await b.readCodes()),codes.map(c => 'P00'+c.toUpperCase()));
  assert.deepEqual(b.commands,[...init,'03']);
});

test('03 • silence, refus, mauvaise source, résultat partiel ou ambigu ne valent jamais zéro',async () => {
  for (const response of [
    '', 'NO DATA', 'STOPPED', '7E9 02 43 00', '43 00', '7E8 03 7F 03 78', '7E8 03 7F 03 31',
    '7E8 02 47 00', '7E8 02 43 01', '7E8 04 43 00 04 20', '7E8 04 43 01 00 00',
    '7E8 04 43 01 03', '7E8 04 43 01 03 XX', '7E8 04 43 01 01 71 00',
    '7E8 06 43 02 03 01 03 01','7E8 02 43 00\r7E8 02 43 00',
    '7E8 10 08 43 03 03 01 01 71', '7E8 21 04 20', '7E8 10 02 43 00 00 00 00 00',
    '7E8 10 08 43 03 03 01 01 71\r7E9 21 04 20',
    '7E8 10 08 43 03 03 01 01 71\r7E8 22 04 20',
    '7E8 10 08 43 03 03 01 01 71\r7E8 21 04',
    '7E8 10 08 43 03 03 01 01 71\r7E8 21 04 20\r7E8 22 00',
    '7E8 10 0E 43 06 01 43 01 96\r7E8 21 02 34\r7E8 22 52 43 80 AB C0 DE',
    '7E8 02 43 00\rCAN ERROR', '7E8 02 43 00\rNO DATA', 'X'.repeat(4097)
  ]) {
    const b = bench({override:{'03':response}});
    await assert.rejects(b.readCodes(),/OBD|moteur|longue/);
    assert.deepEqual(b.commands,[...init,'03']);
    assert.equal(b.device.gatt.closed,1);
  }
});

test('03 • exclusivité avec le mode 01, annulation et rupture ne produisent aucun résultat',async () => {
  for (const mode of ['abort','disconnect','timeout']) {
    const b = bench({override:{'03':null},onWrite(cmd, controller, device){
      if (cmd !== '03') return;
      if (mode === 'abort') controller.abort();
      if (mode === 'disconnect') device.dispatchEvent(new Event('gattserverdisconnected'));
    }});
    const reading = b.readCodes();
    await assert.rejects(b.run(),/en cours/);
    await assert.rejects(reading, mode === 'abort' ? {name:'AbortError'} :
      (mode === 'timeout' ? /Délai/ : /interrompue/));
    assert.deepEqual(b.commands,[...init,'03']);
    assert.equal(b.device.gatt.closed,1);
  }
  const b = bench();
  b.controller.abort();
  await assert.rejects(b.readCodes(), {name:'AbortError'});
  assert.equal(b.chooser.length,0);
});
