import { NativeBiometric } from '@capgo/capacitor-native-biometric';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { Capacitor } from '@capacitor/core';
import { Camera, CameraResultType, CameraSource } from '@capacitor/camera';
import { jsPDF } from 'jspdf';
import 'jspdf-autotable';
window.jspdf = { jsPDF };

const STORAGE_KEYS = {
      INSPECTOR: 'censo_ge_inspector_v2',
      CATALOG: 'censo_ge_catalog_v2',
      EXPEDIENTES: 'censo_ge_expedientes_v2'
    };

    const DEFAULT_CATALOG = [
      { id: 1, nombre: "Bombillo LED 9W", watts: 9, voltios: 110, fp: 0.90, categoria: "hogar" },
      { id: 2, nombre: "Reflector LED Exterior 50W", watts: 50, voltios: 110, fp: 0.92, categoria: "hogar" },
      { id: 3, nombre: "Televisor LED 42 pulgadas", watts: 85, voltios: 110, fp: 0.90, categoria: "hogar" },
      { id: 4, nombre: "Ventilador de Pedestal 65W", watts: 65, voltios: 110, fp: 0.85, categoria: "motor" },
      { id: 5, nombre: "Nevera Doméstica 14 pies", watts: 220, voltios: 110, fp: 0.85, categoria: "motor" },
      { id: 6, nombre: "Congelador Horizontal 300L", watts: 320, voltios: 110, fp: 0.85, categoria: "motor" },
      { id: 7, nombre: "Lavadora Automática 12 kg", watts: 500, voltios: 110, fp: 0.82, categoria: "motor" },
      { id: 8, nombre: "Microondas 1100W", watts: 1100, voltios: 110, fp: 0.95, categoria: "hogar" },
      { id: 9, nombre: "Bomba de Agua 1 HP", watts: 746, voltios: 220, fp: 0.85, categoria: "motor" },
      { id: 10, nombre: "Aire Acondicionado Split 12000 BTU", watts: 1150, voltios: 220, fp: 0.90, categoria: "motor" },
      { id: 11, nombre: "Aire Acondicionado Split 18000 BTU", watts: 1750, voltios: 220, fp: 0.90, categoria: "motor" },
      { id: 12, nombre: "Aire Acondicionado Central 3 Ton", watts: 3500, voltios: 220, fp: 0.88, categoria: "motor" },
      { id: 13, nombre: "Exhibidor Refrigerado 3 Puertas", watts: 980, voltios: 110, fp: 0.86, categoria: "motor" },
      { id: 14, nombre: "Secadora Eléctrica Residencial", watts: 4500, voltios: 220, fp: 0.98, categoria: "hogar" }
    ];

    let inspectorConfig = null;
    try {
      inspectorConfig = JSON.parse(localStorage.getItem(STORAGE_KEYS.INSPECTOR) || 'null');
    } catch (e) {
      inspectorConfig = null;
    }

    let catalogData = DEFAULT_CATALOG;
    try {
      const savedCat = JSON.parse(localStorage.getItem(STORAGE_KEYS.CATALOG) || 'null');
      if (Array.isArray(savedCat) && savedCat.length) catalogData = savedCat;
    } catch (e) {}

    let expedientes = [];
    try {
      const savedExp = JSON.parse(localStorage.getItem(STORAGE_KEYS.EXPEDIENTES) || 'null');
      if (Array.isArray(savedExp)) expedientes = savedExp;
    } catch (e) {}

    let setupBioEnabled = false;
    let setupBioCredentialId = null;
    let editBioEnabled = false;
    let editBioCredentialId = null;

    let censoItems = [];
    let sinContrato = false;
    let sinAviso = false;
    let medSistema = '1F';
    let lastPinzaCalc = null;
    let attachedPinza = null;
    let activeExpediente = null;
    let adminUnlocked = false;
    let activeFilter = 'todos';

    function showToast(msg) {
      const t = document.getElementById('toast');
      if (!t) return;
      t.textContent = msg;
      t.classList.add('show');
      setTimeout(() => t.classList.remove('show'), 2700);
    }

    async function registerDeviceBiometric(inspectorName, personalCode) {
      try {
        if (!window.Capacitor || !window.Capacitor.isNativePlatform()) {
          return { ok: false, error: 'La huella digital solo se puede activar desde la aplicación Android instalada.' };
        }
        const availability = await NativeBiometric.isAvailable();
        if (!availability || !availability.isAvailable) {
          return { ok: false, error: 'Este teléfono no tiene biometría disponible o no tiene huellas registradas.' };
        }
        await NativeBiometric.verifyIdentity({
          reason: `Confirme su identidad, ${inspectorName || 'inspector'}`,
          title: 'Activar acceso biométrico',
          subtitle: 'Censo - Gestión de Energía',
          description: `Inspector ${personalCode || ''}`,
          negativeButtonText: 'Cancelar'
        });
        return { ok: true, credentialId: 'NATIVE_ANDROID_BIOMETRIC' };
      } catch (err) {
        return { ok: false, error: err };
      }
    }

    async function verifyDeviceBiometric() {
      try {
        if (!window.Capacitor || !window.Capacitor.isNativePlatform()) return false;
        const availability = await NativeBiometric.isAvailable();
        if (!availability || !availability.isAvailable) return false;
        await NativeBiometric.verifyIdentity({
          reason: 'Desbloquear Censo - Gestión de Energía',
          title: 'Verificación del inspector',
          subtitle: 'Autenticación biométrica',
          description: 'Confirme su identidad para continuar',
          negativeButtonText: 'Usar PIN'
        });
        return true;
      } catch (err) {
        return false;
      }
    }

    async function hashPin(pin, saltHex) {
      const salt = saltHex ? Uint8Array.from(saltHex.match(/.{1,2}/g).map(x => parseInt(x, 16))) : crypto.getRandomValues(new Uint8Array(16));
      const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
      const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: 210000, hash: 'SHA-256' }, key, 256);
      const hash = Array.from(new Uint8Array(bits), b => b.toString(16).padStart(2, '0')).join('');
      return { salt: Array.from(salt, b => b.toString(16).padStart(2, '0')).join(''), hash };
    }

    async function verifyStoredPin(pin) {
      if (!inspectorConfig) return false;
      if (inspectorConfig.pinSalt && inspectorConfig.pinHash) {
        const result = await hashPin(pin, inspectorConfig.pinSalt);
        return result.hash === inspectorConfig.pinHash;
      }
      // Compatibilidad con perfiles creados por versiones anteriores; migra el PIN al primer acceso correcto.
      if (inspectorConfig.pin && pin === inspectorConfig.pin) {
        const result = await hashPin(pin);
        inspectorConfig.pinSalt = result.salt;
        inspectorConfig.pinHash = result.hash;
        delete inspectorConfig.pin;
        localStorage.setItem(STORAGE_KEYS.INSPECTOR, JSON.stringify(inspectorConfig));
        return true;
      }
      return false;
    }

    async function toggleSetupBiometric() {
      if (setupBioEnabled) {
        setupBioEnabled = false; setupBioCredentialId = null;
        updateBioToggleUI('setup', false); return;
      }
      const nombre = document.getElementById('setup-nombre').value.trim() || 'Inspector';
      const personal = document.getElementById('setup-personal').value.trim() || '000000';
      const result = await registerDeviceBiometric(nombre, personal);
      if (result.ok) {
        setupBioEnabled = true; setupBioCredentialId = result.credentialId;
        updateBioToggleUI('setup', true); showToast('Autenticación biométrica nativa activada en este teléfono.');
      } else {
        showToast(result.error && result.error.message ? result.error.message : 'No fue posible activar la biometría. Puede utilizar su PIN.');
      }
    }

    async function toggleEditBiometric() {
      if (editBioEnabled) {
        editBioEnabled = false; editBioCredentialId = null;
        updateBioToggleUI('edit', false); return;
      }
      const nombre = document.getElementById('edit-insp-nombre').value.trim() || 'Inspector';
      const personal = document.getElementById('edit-insp-personal').value.trim() || '000000';
      const result = await registerDeviceBiometric(nombre, personal);
      if (result.ok) {
        editBioEnabled = true; editBioCredentialId = result.credentialId;
        updateBioToggleUI('edit', true); showToast('Autenticación biométrica nativa activada.');
      } else {
        showToast(result.error && result.error.message ? result.error.message : 'No fue posible activar la biometría.');
      }
    }

    function updateBioToggleUI(prefix, active) {
      const btn = document.getElementById(`btn-${prefix}-bio`);
      const icon = document.getElementById(`${prefix}-bio-icon`);
      const lbl = document.getElementById(`${prefix}-bio-btn-label`);
      const st = document.getElementById(`${prefix}-bio-status`);
      if (!btn) return;
      btn.classList.toggle('active', active);
      if (icon) icon.innerHTML = active ? '&#9745;' : '&#9744;';
      if (lbl) lbl.textContent = active ? 'Activa' : 'Activar';
      if (st) st.textContent = active ? 'Huella sincronizada y lista para desbloqueo' : 'Desbloqueo biométrico desactivado';
    }

    let applicationLocked = false;
    let appWasBackgrounded = false;

    function lockApplication(show = true) {
      if (!inspectorConfig || document.getElementById('setup-gate').classList.contains('active')) return;
      applicationLocked = true;
      adminUnlocked = false;
      updateAdminBarUI();
      const gate = document.getElementById('app-lock-gate');
      document.getElementById('lock-inspector-label').textContent = `Inspector: ${inspectorConfig.nombre}. Ingrese su PIN o utilice la huella registrada.`;
      document.getElementById('btn-unlock-bio').style.display = inspectorConfig.bioEnabled ? 'block' : 'none';
      gate.classList.toggle('active', Boolean(show));
      if (show) setTimeout(() => document.getElementById('app-lock-pin').focus(), 150);
    }

    async function unlockApplicationWithPin() {
      const input = document.getElementById('app-lock-pin');
      const pin = (input.value || '').trim();
      if (!/^[0-9]{4}$/.test(pin)) { showToast('Ingrese los 4 dígitos del PIN.'); input.focus(); return; }
      if (await verifyStoredPin(pin)) {
        applicationLocked = false;
        input.value = '';
        document.getElementById('app-lock-gate').classList.remove('active');
        showToast('Aplicación desbloqueada.');
      } else {
        input.value = '';
        showToast('PIN incorrecto. Intente nuevamente.');
      }
    }

    async function unlockApplicationWithBiometrics() {
      if (!inspectorConfig || !inspectorConfig.bioEnabled) return;
      if (await verifyDeviceBiometric()) {
        applicationLocked = false;
        document.getElementById('app-lock-pin').value = '';
        document.getElementById('app-lock-gate').classList.remove('active');
        showToast('Aplicación desbloqueada con biometría.');
      } else {
        showToast('No se pudo verificar la huella. Utilice su PIN.');
      }
    }

    function checkInitialSetupGate() {
      const gate = document.getElementById('setup-gate');
      if (!inspectorConfig || !inspectorConfig.nombre || !inspectorConfig.personal || !(inspectorConfig.pinHash || inspectorConfig.pin)) {
        gate.classList.add('active');
        updateBioToggleUI('setup', false);
      } else {
        gate.classList.remove('active');
        // No reutilizar credenciales WebAuthn antiguas/ficticias como si fueran biometría Android nativa.
        if (inspectorConfig.bioEnabled && inspectorConfig.bioCredentialId !== 'NATIVE_ANDROID_BIOMETRIC') {
          inspectorConfig.bioEnabled = false; inspectorConfig.bioCredentialId = null;
          localStorage.setItem(STORAGE_KEYS.INSPECTOR, JSON.stringify(inspectorConfig));
        }
        updateInspectorUI();
        lockApplication(true);
      }
    }

    function updateInspectorUI() {
      if (!inspectorConfig) return;
      const bioTag = inspectorConfig.bioEnabled ? ' · Huella activa' : '';
      document.getElementById('banner-inspector-name').textContent = `Inspector: ${inspectorConfig.nombre}`;
      document.getElementById('banner-inspector-code').textContent = `N.° de personal: ${inspectorConfig.personal}${bioTag}`;
      document.getElementById('inspector-badge-btn').textContent = inspectorConfig.nombre.split(' ')[0];
      document.getElementById('edit-insp-nombre').value = inspectorConfig.nombre;
      document.getElementById('edit-insp-personal').value = inspectorConfig.personal;
      document.getElementById('edit-insp-pin').value = '';
      document.getElementById('edit-insp-pin').placeholder = 'Dejar vacío para conservar el PIN';
      editBioEnabled = Boolean(inspectorConfig.bioEnabled);
      editBioCredentialId = inspectorConfig.bioCredentialId || null;
      updateBioToggleUI('edit', editBioEnabled);
    }

    function handleSetupPersonalInput(el) {
      el.value = el.value.replace(/[^0-9]/g, '').slice(0, 6);
      document.getElementById('cnt-setup-personal').textContent = `${el.value.length} / 6`;
    }

    function handleSetupPinInput(el) {
      el.value = el.value.replace(/[^0-9]/g, '').slice(0, 4);
      document.getElementById('cnt-setup-pin').textContent = `${el.value.length} / 4`;
    }

    async function saveInitialInspectorConfig() {
      const nombre = document.getElementById('setup-nombre').value.trim();
      const personal = document.getElementById('setup-personal').value.trim();
      const pin = document.getElementById('setup-pin').value.trim();
      if (!nombre) {
        showToast('Ingrese el nombre del inspector.');
        document.getElementById('setup-nombre').focus();
        return;
      }
      if (!/^[0-9]{6}$/.test(personal)) {
        showToast('El número de personal debe tener exactamente 6 dígitos.');
        document.getElementById('setup-personal').focus();
        return;
      }
      if (!/^[0-9]{4}$/.test(pin)) {
        showToast('El PIN debe tener exactamente 4 dígitos.');
        document.getElementById('setup-pin').focus();
        return;
      }
      const pinData = await hashPin(pin);
      inspectorConfig = {
        nombre, personal,
        pinSalt: pinData.salt,
        pinHash: pinData.hash,
        bioEnabled: setupBioEnabled,
        bioCredentialId: setupBioCredentialId
      };
      localStorage.setItem(STORAGE_KEYS.INSPECTOR, JSON.stringify(inspectorConfig));
      updateInspectorUI();
      document.getElementById('setup-gate').classList.remove('active');
      applicationLocked = false;
      document.getElementById('app-lock-gate').classList.remove('active');
      showToast('Configuración del inspector guardada.');
    }

    function openInspectorModal() {
      if (inspectorConfig) updateInspectorUI();
      document.getElementById('inspector-modal').classList.add('open');
    }
    function closeInspectorModal() { document.getElementById('inspector-modal').classList.remove('open'); }
    async function saveUpdatedInspectorConfig() {
      const nombre = document.getElementById('edit-insp-nombre').value.trim();
      const personal = document.getElementById('edit-insp-personal').value.trim();
      const pin = document.getElementById('edit-insp-pin').value.trim();
      if (!nombre || !/^[0-9]{6}$/.test(personal) || (pin && !/^[0-9]{4}$/.test(pin))) {
        showToast('Verifique nombre, 6 dígitos de personal y, si cambia el PIN, sus 4 dígitos.');
        return;
      }
      const pinData = pin ? await hashPin(pin) : null;
      inspectorConfig = {
        nombre, personal,
        pinSalt: pinData ? pinData.salt : inspectorConfig.pinSalt,
        pinHash: pinData ? pinData.hash : inspectorConfig.pinHash,
        bioEnabled: editBioEnabled,
        bioCredentialId: editBioCredentialId
      };
      localStorage.setItem(STORAGE_KEYS.INSPECTOR, JSON.stringify(inspectorConfig));
      updateInspectorUI();
      closeInspectorModal();
      showToast('Perfil actualizado.');
    }

    function switchMainTab(tabId) {
      document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
      document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
      const panel = document.getElementById(tabId);
      const nav = document.getElementById('nav-' + tabId);
      if (panel) panel.classList.add('active');
      if (nav) nav.classList.add('active');
      if (tabId === 'tab-mediciones') syncTargetUserBanner();
      if (tabId === 'tab-biblioteca') renderCatalog();
      if (tabId === 'tab-historial') renderExpedientes();
    }

    function goCensoStep(step) {
      [1, 2, 3].forEach(n => {
        const stepEl = document.getElementById('censo-step-' + n);
        const btnEl = document.getElementById('subbtn-step' + n);
        if (stepEl) stepEl.classList.toggle('active', n === step);
        if (btnEl) btnEl.classList.toggle('active', n === step);
      });
      syncTargetUserBanner();
    }

    function goBibSubtab(n) {
      [1, 2].forEach(i => {
        document.getElementById('bib-subpanel-' + i).classList.toggle('active', i === n);
        document.getElementById('bib-subbtn-' + i).classList.toggle('active', i === n);
      });
      if (n === 1) renderCatalog();
    }

    function getSubscriberReferenceLabel() {
      const nombre = (document.getElementById('censo-nombre').value || '').trim();
      const contrato = (document.getElementById('censo-contrato').value || '').trim();
      if (!sinContrato && contrato) {
        return `Contrato ${contrato}${nombre ? ' · ' + nombre : ''}`;
      }
      if (nombre) {
        return `Usuario: ${nombre} (${sinContrato ? 'Sin contrato' : 'Contrato pendiente'})`;
      }
      return 'Suscriptor sin identificar (Complete Nombre o Contrato en Paso 1)';
    }

    function syncTargetUserBanner() {
      const ref = getSubscriberReferenceLabel();
      const medBanner = document.getElementById('med-target-user-banner');
      if (medBanner) {
        medBanner.innerHTML = `<span>&#128279; Asociar medición a: <strong>${ref}</strong></span>` +
          (attachedPinza ? `<span class="pill-status">Adjunta</span>` : ``);
      }
      const st1 = document.getElementById('step1-pinza-status');
      const st2 = document.getElementById('step2-pinza-status');
      if (attachedPinza) {
        const msg = `<span>&#9889; Pinza adjunta (${attachedPinza.sistema}): <strong>${attachedPinza.w.toFixed(0)} W · ${attachedPinza.kw.toFixed(2)} kW · ${attachedPinza.kva.toFixed(2)} kVA · ${attachedPinza.kwhDia.toFixed(2)} kWh/d</strong></span><button type="button" class="btn btn-outline btn-sm" onclick="clearAttachedPinza()">Quitar</button>`;
        if (st1) { st1.style.display = 'flex'; st1.innerHTML = msg; }
        if (st2) { st2.style.display = 'flex'; st2.innerHTML = msg; }
      } else {
        if (st1) st1.style.display = 'none';
        if (st2) {
          st2.style.display = 'flex';
          st2.innerHTML = `<span>&#9889; Sin medición de pinza adjunta a <strong>${ref}</strong></span><button type="button" class="btn btn-outline btn-sm" onclick="switchMainTab('tab-mediciones')">Ir a Pinza</button>`;
        }
      }
    }

    function clearAttachedPinza() {
      attachedPinza = null;
      syncTargetUserBanner();
      showToast('Medición por pinza desvinculada.');
    }

    function toggleSinContrato() {
      sinContrato = !sinContrato;
      const btn = document.getElementById('btn-sin-contrato');
      const icon = document.getElementById('sin-contrato-icon');
      const pod = document.getElementById('pod-contrato');
      const inp = document.getElementById('censo-contrato');
      const sel = document.getElementById('censo-contrato-tipo');
      const help = document.getElementById('help-contrato');
      if (btn) btn.classList.toggle('active', sinContrato);
      if (icon) icon.innerHTML = sinContrato ? '&#9745;' : '&#9744;';
      if (pod) pod.classList.toggle('disabled-pod', sinContrato);
      if (inp) {
        inp.disabled = sinContrato;
        if (sinContrato) inp.value = '';
      }
      if (sel) sel.disabled = sinContrato;
      if (help) {
        help.textContent = sinContrato ? 'Marcado: Por contratación (Sin contrato).' : '';
      }
      syncTargetUserBanner();
    }

    function handleContratoTipoChange() {
      const tipo = document.getElementById('censo-contrato-tipo').value;
      const inp = document.getElementById('censo-contrato');
      inp.value = '';
      if (tipo === '10000') {
        inp.maxLength = 12;
        inp.placeholder = '100001234567';
      } else {
        inp.maxLength = 15;
        inp.placeholder = 'K123456789012.1';
      }
      syncTargetUserBanner();
    }

    function handleContratoInput(el) {
      const tipo = document.getElementById('censo-contrato-tipo').value;
      if (tipo === '10000') {
        el.value = el.value.replace(/[^0-9]/g, '').slice(0, 12);
      } else {
        el.value = el.value.toUpperCase().replace(/[^K0-9.]/g, '').slice(0, 15);
      }
      syncTargetUserBanner();
    }

    function toggleSinAviso() {
      sinAviso = !sinAviso;
      const btn = document.getElementById('btn-sin-aviso');
      const icon = document.getElementById('sin-aviso-icon');
      const pod = document.getElementById('pod-aviso');
      const inp = document.getElementById('censo-aviso');
      const cnt = document.getElementById('cnt-aviso');
      const help = document.getElementById('help-aviso');
      if (btn) btn.classList.toggle('active', sinAviso);
      if (icon) icon.innerHTML = sinAviso ? '&#9745;' : '&#9744;';
      if (pod) pod.classList.toggle('disabled-pod', sinAviso);
      if (inp) {
        inp.disabled = sinAviso;
        if (sinAviso) inp.value = '';
      }
      if (cnt) cnt.textContent = sinAviso ? 'Sin aviso' : '0 / 12';
      if (help) help.textContent = sinAviso ? 'Marcado: Inspección sin número de aviso.' : '';
    }

    function handleAvisoInput(el) {
      el.value = el.value.replace(/[^0-9]/g, '').slice(0, 12);
      document.getElementById('cnt-aviso').textContent = `${el.value.length} / 12`;
    }

    function updateDireccionCounter() {
      const len = document.getElementById('censo-direccion').value.length;
      document.getElementById('cnt-direccion').textContent = `${len} / 240`;
    }

    function validateStep1AndNext() {
      const nombreEl = document.getElementById('censo-nombre');
      const contratoEl = document.getElementById('censo-contrato');
      const avisoEl = document.getElementById('censo-aviso');
      const dirEl = document.getElementById('censo-direccion');

      const nombre = (nombreEl.value || '').trim();
      const contrato = (contratoEl.value || '').trim();
      const aviso = (avisoEl.value || '').trim();
      const direccion = (dirEl.value || '').trim();

      if (!nombre) {
        showToast('Ingrese el nombre del usuario o razón social.');
        nombreEl.focus();
        return;
      }
      if (!sinContrato && !contrato) {
        showToast('Ingrese el número de contrato o marque "Por contratación (Sin contrato)".');
        contratoEl.focus();
        return;
      }
      if (!sinAviso && aviso.length !== 12) {
        showToast('El número de aviso debe tener 12 dígitos o marque "Sin aviso".');
        avisoEl.focus();
        return;
      }
      if (!direccion) {
        showToast('Ingrese la dirección del inmueble.');
        dirEl.focus();
        return;
      }
      goCensoStep(2);
    }

    function populateEquipoSelect() {
      const sel = document.getElementById('censo-equipo-select');
      sel.innerHTML = catalogData.map(eq => `<option value="${eq.id}">${eq.nombre} (${eq.watts} W · ${eq.voltios} V)</option>`).join('');
      updateSelectedEquipoPreview();
    }

    function updateSelectedEquipoPreview() {
      const id = Number(document.getElementById('censo-equipo-select').value);
      const eq = catalogData.find(x => x.id === id) || catalogData[0];
      if (!eq) return;
      document.getElementById('prev-watts').textContent = `${eq.watts} W`;
      document.getElementById('prev-voltaje').textContent = `${eq.voltios} V`;
      document.getElementById('prev-fp').textContent = eq.fp.toFixed(2);
    }

    function adjustQty(delta) {
      const inp = document.getElementById('censo-cantidad');
      inp.value = Math.max(1, (parseInt(inp.value, 10) || 1) + delta);
    }

    function addEquipoToCenso() {
      const id = Number(document.getElementById('censo-equipo-select').value);
      const eq = catalogData.find(x => x.id === id);
      const cant = Math.max(1, parseInt(document.getElementById('censo-cantidad').value, 10) || 1);
      const tiempo = Math.max(0.1, parseFloat(document.getElementById('censo-tiempo').value) || 1);
      const unidad = document.getElementById('censo-unidad-tiempo').value;
      const horasDia = unidad === 'minutos' ? tiempo / 60 : tiempo;
      if (!eq) return;

      censoItems.push({ ...eq, cant, horasDia });
      renderCensoItems();
      showToast(`Añadido: ${cant}x ${eq.nombre}`);
    }

    function removeCensoItem(idx) {
      censoItems.splice(idx, 1);
      renderCensoItems();
    }

    function computeCensoTotals(items) {
      let totalW = 0, totalKva = 0, totalKvar = 0, kwhDia = 0;
      items.forEach(it => {
        const w = it.watts * it.cant;
        const fp = Math.min(1, Math.max(0.5, it.fp));
        const va = w / fp;
        const kva = va / 1000;
        const kvar = Math.sqrt(Math.max(0, kva * kva - (w / 1000) * (w / 1000)));
        totalW += w;
        totalKva += kva;
        totalKvar += kvar;
        kwhDia += (w * it.horasDia) / 1000;
      });
      return {
        totalW,
        totalKw: totalW / 1000,
        totalKva,
        totalKvar,
        kwhDia,
        kwhMes: kwhDia * 30
      };
    }

    function renderCensoItems() {
      const container = document.getElementById('censo-items-container');
      document.getElementById('count-items').textContent = censoItems.length;
      if (!censoItems.length) {
        container.innerHTML = '<div class="empty-state">Aún no hay equipos agregados.</div>';
        document.getElementById('live-subtotal').textContent = '0 W · 0.00 kVA · 0.00 kWh/d';
        return;
      }
      const totals = computeCensoTotals(censoItems);
      const rows = censoItems.map((it, idx) => {
        const w = it.watts * it.cant;
        const kva = (w / Math.max(0.5, it.fp)) / 1000;
        const kwh = (w * it.horasDia) / 1000;
        return `<tr>
          <td><strong>${it.nombre}</strong><br><small style="color:var(--md-on-surface-variant);">${it.voltios}V · FP ${it.fp.toFixed(2)} · ${it.horasDia.toFixed(1)}h/d</small></td>
          <td class="num">${it.cant}</td>
          <td class="num">${w.toLocaleString('es-VE')} W</td>
          <td class="num">${kva.toFixed(2)}</td>
          <td class="num">${kwh.toFixed(2)}</td>
          <td><button type="button" class="del-row-btn" onclick="removeCensoItem(${idx})">&times;</button></td>
        </tr>`;
      }).join('');

      container.innerHTML = `<div class="table-wrap"><table>
        <thead><tr><th>Equipo</th><th class="num">Cant.</th><th class="num">W</th><th class="num">kVA</th><th class="num">kWh/d</th><th></th></tr></thead>
        <tbody>${rows}</tbody>
      </table></div>`;
      document.getElementById('live-subtotal').textContent = `${totals.totalW.toLocaleString('es-VE')} W · ${totals.totalKva.toFixed(2)} kVA · ${totals.kwhDia.toFixed(2)} kWh/d`;
    }

    function finalizarYGuardarCenso() {
      const nombre = document.getElementById('censo-nombre').value.trim();
      const direccion = document.getElementById('censo-direccion').value.trim();
      if (!nombre || !direccion) {
        showToast('Complete primero los datos del suscriptor en el Paso 1.');
        goCensoStep(1);
        return;
      }
      if (!censoItems.length) {
        showToast('Agregue al menos un equipo al listado del censo.');
        return;
      }
      const contrato = sinContrato ? 'POR CONTRATACIÓN (SIN CONTRATO)' : (document.getElementById('censo-contrato').value.trim() || 'SIN CONTRATO');
      const aviso = sinAviso ? 'SIN AVISO' : (document.getElementById('censo-aviso').value.trim() || 'SIN AVISO');
      const totals = computeCensoTotals(censoItems);
      const has220 = censoItems.some(x => x.voltios === 220);
      const sistemaSugerido = totals.totalKva > 15 ? 'Trifásico 120/208 V (4 Hilos)' : (has220 || totals.totalKva > 5 ? 'Bifásico 120/240 V (3 Hilos)' : 'Monofásico 120 V (2 Hilos)');

      const inspName = inspectorConfig ? inspectorConfig.nombre : 'Inspector';
      const inspCode = inspectorConfig ? inspectorConfig.personal : '000000';

      const exp = {
        id: 'EXP-' + new Date().getFullYear() + '-' + String(expedientes.length + 1).padStart(3, '0'),
        fecha: new Date().toLocaleString('es-VE', { dateStyle: 'short', timeStyle: 'short' }),
        nombre,
        contrato,
        aviso,
        direccion,
        inspectorNombre: inspName,
        inspectorPersonal: inspCode,
        items: JSON.parse(JSON.stringify(censoItems)),
        ...totals,
        sistemaSugerido,
        pinza: attachedPinza ? { ...attachedPinza, vinculadoA: getSubscriberReferenceLabel() } : null,
        meterPhoto: null,
        sheetPhotos: []
      };

      expedientes.unshift(exp);
      localStorage.setItem(STORAGE_KEYS.EXPEDIENTES, JSON.stringify(expedientes));
      activeExpediente = exp;
      renderExpedienteDetail(exp);
      goCensoStep(3);
      showToast('Expediente generado y guardado.');
    }

    function buildComparisonBlock(exp) {
      if (!exp.pinza) {
        return `<div class="evidence-block">
          <div class="evidence-header">
            <h4>Comparativa: Censo por Equipos vs. Medición por Pinza</h4>
            <span class="pill-status locked">Sin Pinza Vinculada</span>
          </div>
          <p style="font-size:0.76rem; color:var(--md-on-surface-variant); margin-bottom:8px;">No hay una medición por pinza adjunta a este usuario. Puede realizar la medición en la pestaña <strong>Mediciones</strong> y adjuntarla para generar la gráfica comparativa.</p>
          <button type="button" class="btn btn-secondary btn-sm" onclick="switchMainTab('tab-mediciones')">Ir a Mediciones por Pinza &#9889;</button>
        </div>`;
      }

      const p = exp.pinza;
      const metrics = [
        { label: 'Potencia Activa (W)', unit: 'W', censo: exp.totalW, pinza: p.w, dec: 0 },
        { label: 'Potencia Activa (kW)', unit: 'kW', censo: exp.totalKw, pinza: p.kw, dec: 2 },
        { label: 'Potencia Aparente (kVA)', unit: 'kVA', censo: exp.totalKva, pinza: p.kva, dec: 2 },
        { label: 'Potencia Reactiva (kVAr)', unit: 'kVAr', censo: exp.totalKvar, pinza: p.kvar, dec: 2 },
        { label: 'Energía Diaria (kWh/día)', unit: 'kWh/d', censo: exp.kwhDia, pinza: p.kwhDia, dec: 2 }
      ];

      let simSum = 0;
      const rowsHtml = metrics.map(m => {
        const diff = m.pinza - m.censo;
        const maxV = Math.max(m.censo, m.pinza, 0.0001);
        const sim = Math.max(0, 100 - (Math.abs(diff) / maxV) * 100);
        simSum += sim;
        const simClass = sim >= 85 ? 'sim-high' : (sim >= 65 ? 'sim-mid' : 'sim-low');
        const sign = diff > 0 ? '+' : '';
        return `<tr>
          <td><strong>${m.label}</strong></td>
          <td class="num">${m.censo.toFixed(m.dec)}</td>
          <td class="num">${m.pinza.toFixed(m.dec)}</td>
          <td class="num">${sign}${diff.toFixed(m.dec)}</td>
          <td class="num"><span class="sim-badge ${simClass}">${sim.toFixed(1)}%</span></td>
        </tr>`;
      }).join('');

      const globalSim = (simSum / metrics.length).toFixed(1);

      const svgRows = metrics.map((m, i) => {
        const yBase = 18 + i * 44;
        const maxPair = Math.max(m.censo, m.pinza, 0.001);
        const wCenso = Math.max(4, (m.censo / maxPair) * 185);
        const wPinza = Math.max(4, (m.pinza / maxPair) * 185);
        return `
          <text x="4" y="${yBase}" font-size="10.5" font-weight="700" fill="#141B29">${m.label}</text>
          <rect x="4" y="${yBase + 5}" width="${wCenso.toFixed(1)}" height="10" rx="4" fill="#1B56DB" />
          <text x="${(wCenso + 9).toFixed(1)}" y="${yBase + 13}" font-size="9.5" font-weight="700" fill="#103A9E">${m.censo.toFixed(m.dec)} ${m.unit}</text>
          <rect x="4" y="${yBase + 18}" width="${wPinza.toFixed(1)}" height="10" rx="4" fill="#4B469E" />
          <text x="${(wPinza + 9).toFixed(1)}" y="${yBase + 26}" font-size="9.5" font-weight="700" fill="#4B469E">${m.pinza.toFixed(m.dec)} ${m.unit}</text>
        `;
      }).join('');

      return `<div class="chart-panel">
        <div class="chart-title-row">
          <span>Comparativa: Censo vs. Pinza (${globalSim}% similitud)</span>
          <div class="chart-legend-inline">
            <span><i class="dot-census"></i>Censo Equipos</span>
            <span><i class="dot-clamp"></i>Pinza (${p.sistema} · ${p.voltaje}V)</span>
          </div>
        </div>
        <div style="font-size:0.71rem; color:var(--md-on-surface-variant); margin-bottom:8px;">
          Registro vinculado: <strong>${p.vinculadoA || exp.nombre}</strong> · Neutro medido: <strong>${p.inMed.toFixed(1)} A</strong> (Teórico: ${p.inTeorico.toFixed(1)} A) · Desequilibrio: <strong>${p.desequilibrio.toFixed(1)}%</strong>
        </div>

        <svg viewBox="0 0 320 242" width="100%" style="background:#F8FAFE; border:1px solid #E2E9F5; border-radius:10px; margin-bottom:9px; display:block;">
          ${svgRows}
        </svg>

        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Magnitud</th>
                <th class="num">Censo</th>
                <th class="num">Pinza</th>
                <th class="num">Dif. (&Delta;)</th>
                <th class="num">Similitud</th>
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>
        </div>
      </div>`;
    }

    function renderExpedienteDetail(exp) {
      document.getElementById('resultados-empty').style.display = 'none';
      const box = document.getElementById('resultados-content');
      box.style.display = 'block';

      const isSinContrato = exp.contrato.includes('SIN CONTRATO');
      const feasibilityHtml = exp.totalKva > 10
        ? `<div class="feasibility-banner"><strong>Alerta de Carga Mayor a 10 kVA (${exp.totalKva.toFixed(2)} kVA)</strong>La demanda calculada supera los 10 kVA. Verifique capacidad del banco de transformación, calibre de acometida y protecciones antes de energizar.</div>`
        : '';

      const itemsRows = exp.items.map(it => {
        const w = it.watts * it.cant;
        const kva = (w / Math.max(0.5, it.fp)) / 1000;
        const kwh = (w * it.horasDia) / 1000;
        return `<tr>
          <td>${it.nombre}</td>
          <td class="num">${it.cant}</td>
          <td class="num">${w.toLocaleString('es-VE')}</td>
          <td class="num">${kva.toFixed(2)}</td>
          <td class="num">${kwh.toFixed(2)}</td>
        </tr>`;
      }).join('');

      const sheetsHtml = (exp.sheetPhotos || []).map((src, i) => `
        <div class="sheet-thumb">
          <img src="${src}" alt="Planilla ${i + 1}" />
          <span>Planilla #${i + 1}</span>
          <button type="button" class="btn btn-danger-soft btn-sm" style="width:100%; padding:2px 4px; min-height:24px;" onclick="removeSheetPhoto(${i})">Quitar</button>
        </div>
      `).join('');

      box.innerHTML = `
        <div class="card">
          <div class="card-title">
            <span>Expediente Técnico · ${exp.id}</span>
            <span class="system-tag">${exp.fecha}</span>
          </div>
          <p class="card-subtitle">Inspector: <strong>${exp.inspectorNombre}</strong> (Personal #${exp.inspectorPersonal})</p>

          ${feasibilityHtml}

          <div class="legend-box">
            <div class="legend-header">
              <h3>Datos del Suscriptor</h3>
              <span class="system-tag">${exp.sistemaSugerido}</span>
            </div>
            <div class="legend-grid">
              <div class="legend-item"><small>Titular / Razón Social</small><strong>${exp.nombre}</strong></div>
              <div class="legend-item"><small>Contrato</small><strong>${exp.contrato}</strong></div>
              <div class="legend-item"><small>Número de Aviso</small><strong>${exp.aviso}</strong></div>
              <div class="legend-item"><small>Equipos Censados</small><strong>${exp.items.reduce((a, b) => a + b.cant, 0)} unidades</strong></div>
            </div>
            <div class="legend-notes"><strong>Dirección:</strong> ${exp.direccion}</div>
          </div>

          <div class="kpi-grid-4">
            <div class="kpi-card kpi-w"><div class="kpi-label">Carga Total (W)</div><div class="kpi-value">${exp.totalW.toLocaleString('es-VE')}<span class="kpi-unit">W</span></div></div>
            <div class="kpi-card kpi-kw"><div class="kpi-label">Potencia Activa (kW)</div><div class="kpi-value">${exp.totalKw.toFixed(2)}<span class="kpi-unit">kW</span></div></div>
            <div class="kpi-card kpi-kva"><div class="kpi-label">Demanda Aparente</div><div class="kpi-value">${exp.totalKva.toFixed(2)}<span class="kpi-unit">kVA</span></div></div>
            <div class="kpi-card kpi-kvar"><div class="kpi-label">Potencia Reactiva</div><div class="kpi-value">${exp.totalKvar.toFixed(2)}<span class="kpi-unit">kVAr</span></div></div>
          </div>
          <div class="kpi-grid-2">
            <div class="kpi-card kpi-kwh"><div class="kpi-label">Energía Diaria</div><div class="kpi-value">${exp.kwhDia.toFixed(2)}<span class="kpi-unit">kWh/día</span></div></div>
            <div class="kpi-card kpi-mes"><div class="kpi-label">Proyección Mensual (30d)</div><div class="kpi-value">${exp.kwhMes.toFixed(1)}<span class="kpi-unit">kWh/mes</span></div></div>
          </div>

          ${buildComparisonBlock(exp)}

          <div class="card-title" style="margin-top:8px;">Detalle de Cargas Censadas</div>
          <div class="table-wrap" style="margin-bottom:12px;">
            <table>
              <thead><tr><th>Equipo</th><th class="num">Cant.</th><th class="num">W</th><th class="num">kVA</th><th class="num">kWh/d</th></tr></thead>
              <tbody>${itemsRows}</tbody>
            </table>
          </div>

          <!-- EVIDENCIA FOTOGRAFICA CONDICIONAL DEL MEDIDOR -->
          <div class="evidence-block ${isSinContrato ? 'locked-block' : ''}">
            <div class="evidence-header">
              <h4>Fotografía del Medidor</h4>
              <span class="pill-status ${isSinContrato ? 'locked' : ''}">${isSinContrato ? 'Bloqueado (Sin Contrato)' : 'Habilitado'}</span>
            </div>
            ${isSinContrato
              ? `<p style="font-size:0.75rem; color:var(--md-on-surface-variant);">Captura deshabilitada porque el inmueble está marcado <strong>Por contratación (Sin contrato)</strong>.</p>`
              : `<input type="file" id="meter-photo-input" accept="image/*" capture="environment" style="display:none;" onchange="handleMeterPhotoUpload(this)" />
                 <button type="button" class="btn btn-outline btn-sm" onclick="document.getElementById('meter-photo-input').click()">&#128247; Capturar / Subir Foto del Medidor</button>
                 ${exp.meterPhoto ? `<div class="photo-preview-box"><img src="${exp.meterPhoto}" alt="Medidor" /></div>` : ''}`
            }
          </div>

          <!-- DIGITALIZACION DE PLANILLAS FISICAS -->
          <div class="evidence-block">
            <div class="evidence-header">
              <h4>Planillas Físicas (${(exp.sheetPhotos || []).length} / 3)</h4>
              <span class="pill-status">Cámara y galería</span>
            </div>
            <p style="font-size:0.74rem; color:var(--md-on-surface-variant); margin-bottom:7px;">Tome las tres fotografías en orden o selecciónelas de la galería. Al completar las 3, se generará y adjuntará automáticamente un PDF al expediente.</p>
            <div class="btn-row">
              <button type="button" class="btn btn-primary btn-sm" onclick="takeSheetPhoto()" ${(exp.sheetPhotos || []).length >= 3 ? 'disabled' : ''}>&#128247; Tomar foto ${(exp.sheetPhotos || []).length + 1}/3</button>
              <button type="button" class="btn btn-outline btn-sm" onclick="pickSheetPhoto()" ${(exp.sheetPhotos || []).length >= 3 ? 'disabled' : ''}>&#128444; Elegir de galería</button>
            </div>
            ${(exp.sheetPhotos && exp.sheetPhotos.length) ? `<div class="sheets-grid">${sheetsHtml}</div>` : ''}
            ${exp.sheetPdfPath ? `<div class="legend-notes" style="margin-top:8px;"><strong>PDF fotográfico adjunto:</strong> generado el ${exp.sheetPdfGeneratedAt ? new Date(exp.sheetPdfGeneratedAt).toLocaleString('es-VE') : 'Disponible'}<div class="btn-row"><button type="button" class="btn btn-outline btn-sm" onclick="shareSheetPhotosPDF()">Compartir PDF de planillas</button></div></div>` : ((exp.sheetPhotos || []).length === 3 ? `<div class="btn-row"><button type="button" class="btn btn-outline btn-sm" onclick="regenerateSheetPhotosPDF()">Reintentar creación del PDF</button></div>` : '')}
          </div>

          <div class="btn-row">
            <button type="button" class="btn btn-primary" onclick="exportExpedientePDF()">Descargar Reporte PDF &#128196;</button>
            <button type="button" class="btn btn-whatsapp" onclick="shareExpedienteWhatsApp()">Compartir Resumen &#128172;</button>
          </div>
          <div class="btn-row">
            <button type="button" class="btn btn-outline" onclick="goCensoStep(2)">&larr; Editar Cargas</button>
            <button type="button" class="btn btn-secondary" onclick="switchMainTab('tab-historial')">Ir a Expedientes</button>
          </div>
        </div>
      `;
    }

    function handleMeterPhotoUpload(input) {
      const file = input.files && input.files[0];
      if (!file || !activeExpediente) return;
      const reader = new FileReader();
      reader.onload = e => {
        activeExpediente.meterPhoto = e.target.result;
        localStorage.setItem(STORAGE_KEYS.EXPEDIENTES, JSON.stringify(expedientes));
        renderExpedienteDetail(activeExpediente);
        showToast('Fotografía del medidor adjuntada.');
      };
      reader.readAsDataURL(file);
    }

    function persistExpedientes() {
      localStorage.setItem(STORAGE_KEYS.EXPEDIENTES, JSON.stringify(expedientes));
    }

    function remainingSheetPhotoSlots() {
      const photos = activeExpediente && Array.isArray(activeExpediente.sheetPhotos) ? activeExpediente.sheetPhotos : [];
      return Math.max(0, 3 - photos.length);
    }

    async function captureSheetPhoto(source) {
      if (!activeExpediente) {
        showToast('Primero abra un expediente.');
        return;
      }
      if (remainingSheetPhotoSlots() <= 0) {
        showToast('El expediente ya tiene las 3 fotografías de planillas.');
        return;
      }
      try {
        const photo = await Camera.getPhoto({
          quality: 72,
          width: 1600,
          height: 2000,
          correctOrientation: true,
          resultType: CameraResultType.Base64,
          source,
          saveToGallery: false,
          allowEditing: false
        });
        if (!photo || !photo.base64String) throw new Error('La cámara no devolvió una imagen.');
        const mime = photo.format === 'png' ? 'image/png' : 'image/jpeg';
        const dataUrl = `data:${mime};base64,${photo.base64String}`;
        activeExpediente.sheetPhotos = activeExpediente.sheetPhotos || [];
        if (activeExpediente.sheetPhotos.length >= 3) return;
        activeExpediente.sheetPhotos.push(dataUrl);
        persistExpedientes();
        renderExpedienteDetail(activeExpediente);
        const count = activeExpediente.sheetPhotos.length;
        showToast(`Fotografía ${count} de 3 guardada en el expediente.`);
        if (count === 3) {
          try {
            await generateSheetPhotosPDF(activeExpediente);
          } catch (pdfError) {
            console.error('Las fotografías quedaron guardadas, pero falló la creación del PDF:', pdfError);
            showToast('Las 3 fotos están guardadas, pero no se pudo crear el PDF. Puede intentarlo nuevamente.');
          }
        }
      } catch (err) {
        if (err && (err.message === 'User cancelled photos app' || err.message === 'User cancelled camera')) return;
        console.error('Error al capturar/seleccionar planilla:', err);
        showToast(`No se pudo añadir la fotografía: ${err && err.message ? err.message : 'revise los permisos de cámara y galería.'}`);
      }
    }

    function takeSheetPhoto() {
      return captureSheetPhoto(CameraSource.Camera);
    }

    function pickSheetPhoto() {
      return captureSheetPhoto(CameraSource.Photos);
    }

    // Compatibilidad con el selector de archivos usado en versiones anteriores.
    function handleSheetPhotosUpload(input) {
      const files = Array.from(input.files || []);
      if (!files.length || !activeExpediente) return;
      const available = remainingSheetPhotoSlots();
      if (!available) {
        showToast('Ya alcanzó el máximo de 3 planillas físicas.');
        input.value = '';
        return;
      }
      const selected = files.slice(0, available);
      let processed = 0;
      selected.forEach(file => {
        const reader = new FileReader();
        reader.onload = async e => {
          try {
            activeExpediente.sheetPhotos = activeExpediente.sheetPhotos || [];
            if (activeExpediente.sheetPhotos.length < 3) activeExpediente.sheetPhotos.push(e.target.result);
            persistExpedientes();
            processed++;
            if (processed === selected.length) {
              renderExpedienteDetail(activeExpediente);
              if (activeExpediente.sheetPhotos.length === 3) {
                try { await generateSheetPhotosPDF(activeExpediente); }
                catch (pdfError) { console.error('Error al crear PDF de planillas:', pdfError); showToast('Las fotos están guardadas, pero no se pudo crear el PDF.'); }
              } else {
                showToast('Fotografías añadidas al expediente.');
              }
            }
          } catch (err) {
            console.error('No se pudieron guardar las fotografías:', err);
            showToast('No hay espacio suficiente para guardar las fotografías.');
          }
        };
        reader.onerror = () => showToast('No se pudo leer una de las fotografías.');
        reader.readAsDataURL(file);
      });
      input.value = '';
    }

    async function generateSheetPhotosPDF(exp, showMessage = true) {
      if (!exp || !Array.isArray(exp.sheetPhotos) || exp.sheetPhotos.length !== 3) return null;
      const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
      exp.sheetPhotos.forEach((dataUrl, index) => {
        if (index > 0) doc.addPage();
        doc.setFillColor(16, 58, 158);
        doc.rect(0, 0, 210, 23, 'F');
        doc.setTextColor(255, 255, 255);
        doc.setFontSize(12);
        doc.text(`PLANILLA FÍSICA ${index + 1} DE 3`, 14, 15);
        doc.setTextColor(35, 45, 60);
        doc.setFontSize(9);
        doc.text(`Expediente: ${exp.id || 'N/A'} · Suscriptor: ${String(exp.nombre || 'No indicado').slice(0, 75)}`, 14, 31);
        const props = doc.getImageProperties(dataUrl);
        const maxW = 182;
        const maxH = 245;
        const ratio = Math.min(maxW / props.width, maxH / props.height);
        const w = props.width * ratio;
        const h = props.height * ratio;
        const x = (210 - w) / 2;
        const y = 38 + (maxH - h) / 2;
        const format = dataUrl.startsWith('data:image/png') ? 'PNG' : 'JPEG';
        doc.addImage(dataUrl, format, x, y, w, h, undefined, 'MEDIUM');
      });
      const fileName = `${String(exp.id || 'expediente').replace(/[^a-zA-Z0-9_-]/g, '_')}_planillas_fisicas.pdf`;
      const dataUri = doc.output('datauristring');
      const base64 = dataUriToBase64(dataUri);
      const path = `expedientes/${fileName}`;
      if (Capacitor.isNativePlatform()) {
        await Filesystem.writeFile({ path, data: base64, directory: Directory.Data, recursive: true });
        exp.sheetPdfPath = path;
        exp.sheetPdfFileName = fileName;
        exp.sheetPdfGeneratedAt = new Date().toISOString();
        persistExpedientes();
        if (showMessage) showToast('¡Listo! Las 3 fotografías se guardaron y el PDF quedó adjunto al expediente.');
      } else {
        exp.sheetPdfData = dataUri;
        exp.sheetPdfFileName = fileName;
        exp.sheetPdfGeneratedAt = new Date().toISOString();
        persistExpedientes();
        const blob = doc.output('blob');
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = fileName;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 30000);
        if (showMessage) showToast('PDF fotográfico generado y asociado al expediente.');
      }
      renderExpedienteDetail(exp);
      return exp.sheetPdfPath || exp.sheetPdfData;
    }


    async function regenerateSheetPhotosPDF() {
      if (!activeExpediente || !activeExpediente.sheetPhotos || activeExpediente.sheetPhotos.length !== 3) {
        showToast('Se necesitan exactamente 3 fotografías para crear este PDF.');
        return;
      }
      try {
        await generateSheetPhotosPDF(activeExpediente);
      } catch (err) {
        console.error('Error al reintentar la creación del PDF:', err);
        showToast(`No se pudo crear el PDF: ${err && err.message ? err.message : 'inténtelo nuevamente.'}`);
      }
    }

    async function shareSheetPhotosPDF() {
      if (!activeExpediente || !activeExpediente.sheetPdfPath) {
        showToast('Complete las 3 fotografías para generar el PDF.');
        return;
      }
      try {
        const file = await Filesystem.getUri({ path: activeExpediente.sheetPdfPath, directory: Directory.Data });
        await Share.share({
          title: `Planillas físicas ${activeExpediente.id}`,
          text: `Registro fotográfico de planillas físicas · Expediente ${activeExpediente.id}`,
          files: [file.uri],
          dialogTitle: 'Compartir PDF de planillas físicas'
        });
      } catch (err) {
        if (err && (err.name === 'AbortError' || /cancel/i.test(err.message || ''))) return;
        console.error('Error al compartir PDF fotográfico:', err);
        showToast(`No se pudo compartir el PDF: ${err && err.message ? err.message : 'inténtelo nuevamente.'}`);
      }
    }

    async function removeSheetPhoto(idx) {
      if (!activeExpediente || !activeExpediente.sheetPhotos) return;
      activeExpediente.sheetPhotos.splice(idx, 1);
      if (activeExpediente.sheetPdfPath && Capacitor.isNativePlatform()) {
        try { await Filesystem.deleteFile({ path: activeExpediente.sheetPdfPath, directory: Directory.Data }); } catch (e) { console.warn('No se pudo eliminar el PDF fotográfico anterior:', e); }
      }
      activeExpediente.sheetPdfPath = null;
      activeExpediente.sheetPdfData = null;
      activeExpediente.sheetPdfFileName = null;
      activeExpediente.sheetPdfGeneratedAt = null;
      persistExpedientes();
      renderExpedienteDetail(activeExpediente);
      showToast('Fotografía retirada. El PDF se regenerará al completar las tres imágenes.');
    }

    function buildExpedientePDF() {
      if (!activeExpediente) throw new Error('No hay un expediente seleccionado.');
      const exp = activeExpediente;
      const doc = new jsPDF();

      doc.setFillColor(16, 58, 158);
      doc.rect(0, 0, 210, 26, 'F');
      doc.setTextColor(255, 255, 255);
      doc.setFontSize(14);
      doc.setFont(undefined, 'bold');
      doc.text('Censo - Gestión de Energía', 14, 12);
      doc.setFontSize(9.5);
      doc.setFont(undefined, 'normal');
      doc.text(`Reporte Técnico de Censo de Carga y Mediciones · ${exp.id} · ${exp.fecha}`, 14, 19);

      doc.setTextColor(20, 27, 41);
      doc.setFontSize(10);
      doc.text(`Titular: ${exp.nombre || 'No indicado'}`, 14, 34);
      doc.text(`Contrato: ${exp.contrato || 'No indicado'}   |   Aviso: ${exp.aviso || 'No indicado'}`, 14, 40);
      doc.text(`Dirección: ${exp.direccion || 'No indicada'}`, 14, 46);
      doc.text(`Inspector: ${exp.inspectorNombre || 'No indicado'} (Personal #${exp.inspectorPersonal || 'N/A'})`, 14, 52);

      const summaryRows = [
        ['Carga Total (W)', `${Number(exp.totalW || 0).toLocaleString('es-VE')} W`, exp.pinza ? `${Number(exp.pinza.w || 0).toFixed(0)} W` : 'N/A'],
        ['Potencia Activa (kW)', `${Number(exp.totalKw || 0).toFixed(2)} kW`, exp.pinza ? `${Number(exp.pinza.kw || 0).toFixed(2)} kW` : 'N/A'],
        ['Demanda Aparente (kVA)', `${Number(exp.totalKva || 0).toFixed(2)} kVA`, exp.pinza ? `${Number(exp.pinza.kva || 0).toFixed(2)} kVA` : 'N/A'],
        ['Potencia Reactiva (kVAr)', `${Number(exp.totalKvar || 0).toFixed(2)} kVAr`, exp.pinza ? `${Number(exp.pinza.kvar || 0).toFixed(2)} kVAr` : 'N/A'],
        ['Energía Diaria (kWh/día)', `${Number(exp.kwhDia || 0).toFixed(2)} kWh/d`, exp.pinza ? `${Number(exp.pinza.kwhDia || 0).toFixed(2)} kWh/d` : 'N/A']
      ];

      doc.autoTable({
        startY: 58,
        head: [['Magnitud Eléctrica', 'Censo por Equipos', 'Medición por Pinza']],
        body: summaryRows,
        theme: 'grid',
        headStyles: { fillColor: [27, 86, 219] }
      });

      const eqRows = (Array.isArray(exp.items) ? exp.items : []).map(it => [
        String(it.nombre || ''), String(it.cant || 0), `${it.watts || 0} W`, `${it.voltios || 0} V`,
        `${Number(it.horasDia || 0).toFixed(1)} h/d`, `${(Number(it.watts || 0) * Number(it.cant || 0)).toLocaleString('es-VE')} W`
      ]);
      doc.autoTable({
        startY: doc.lastAutoTable.finalY + 8,
        head: [['Equipo Censado', 'Cant.', 'Pot. Unit.', 'Tensión', 'Uso', 'Total W']],
        body: eqRows.length ? eqRows : [['Sin equipos registrados', '', '', '', '', '']],
        theme: 'striped',
        headStyles: { fillColor: [63, 90, 169] }
      });

      const addPhoto = (dataUrl, title) => {
        if (!dataUrl || typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) return;
        doc.addPage();
        doc.setTextColor(20, 27, 41);
        doc.setFontSize(12);
        doc.text(title, 14, 18);
        const format = dataUrl.startsWith('data:image/png') ? 'PNG' : 'JPEG';
        try { doc.addImage(dataUrl, format, 14, 25, 180, 230, undefined, 'FAST'); } catch (e) {
          console.warn('No se pudo insertar una fotografía en el PDF:', e);
        }
      };
      addPhoto(exp.meterPhoto, 'Evidencia Fotográfica del Medidor');
      (exp.sheetPhotos || []).forEach((imgData, idx) => addPhoto(imgData, `Planilla Física Digitalizada #${idx + 1}`));
      return doc;
    }

    function expedientePdfFileName(exp) {
      const safeName = String(exp.nombre || 'suscriptor').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 48) || 'suscriptor';
      return `${exp.id || 'expediente'}_${safeName}.pdf`;
    }

    function dataUriToBase64(dataUri) {
      const comma = dataUri.indexOf(',');
      if (comma < 0) throw new Error('No se pudo preparar el archivo PDF.');
      return dataUri.slice(comma + 1);
    }

    async function savePdfToDevice(doc, fileName) {
      const dataUri = doc.output('datauristring');
      const base64 = dataUriToBase64(dataUri);
      const saved = await Filesystem.writeFile({
        path: fileName,
        data: base64,
        directory: Directory.Cache,
        recursive: true
      });
      return saved.uri;
    }

    async function exportExpedientePDF() {
      if (!activeExpediente) {
        showToast('Primero abra un expediente para generar el PDF.');
        return;
      }
      try {
        const exp = activeExpediente;
        const doc = buildExpedientePDF();
        const fileName = expedientePdfFileName(exp);

        if (Capacitor.isNativePlatform()) {
          const fileUri = await savePdfToDevice(doc, fileName);
          // En Android, el selector nativo permite guardar el PDF en Descargas/Drive
          // o enviarlo a otra aplicación; evita las descargas bloqueadas del WebView.
          await Share.share({
            title: `Reporte ${exp.id}`,
            text: `Reporte técnico del suscriptor ${exp.nombre || ''} · ${exp.id}`,
            files: [fileUri],
            dialogTitle: 'Guardar o compartir reporte PDF'
          });
          showToast('PDF preparado. Seleccione dónde guardarlo o compartirlo.');
          return;
        }

        const blob = doc.output('blob');
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = fileName;
        link.style.display = 'none';
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 30000);
        showToast('Reporte PDF generado.');
      } catch (err) {
        console.error('Error al generar/guardar PDF:', err);
        showToast(`No se pudo guardar el PDF: ${err && err.message ? err.message : 'revise los permisos e inténtelo nuevamente.'}`);
      }
    }

    async function shareExpedienteWhatsApp() {
      if (!activeExpediente) {
        showToast('Primero abra un expediente para compartirlo.');
        return;
      }
      const exp = activeExpediente;
      const text = `Censo - Gestión de Energía (${exp.id})\n` +
        `Suscriptor: ${exp.nombre || 'No indicado'}\n` +
        `Contrato: ${exp.contrato || 'No indicado'} | Aviso: ${exp.aviso || 'No indicado'}\n` +
        `Dirección: ${exp.direccion || 'No indicada'}\n` +
        `Censo de equipos: ${Number(exp.totalW || 0).toLocaleString('es-VE')} W | ${Number(exp.totalKw || 0).toFixed(2)} kW | ${Number(exp.totalKva || 0).toFixed(2)} kVA | ${Number(exp.totalKvar || 0).toFixed(2)} kVAr | ${Number(exp.kwhDia || 0).toFixed(2)} kWh/día`;
      try {
        if (Capacitor.isNativePlatform()) {
          const doc = buildExpedientePDF();
          const fileUri = await savePdfToDevice(doc, expedientePdfFileName(exp));
          await Share.share({
            title: `Expediente ${exp.id}`,
            text,
            files: [fileUri],
            dialogTitle: 'Compartir expediente técnico'
          });
          return;
        }
        if (navigator.share) {
          await navigator.share({ title: `Expediente ${exp.id}`, text });
        } else {
          const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(text)}`;
          window.location.href = whatsappUrl;
        }
      } catch (err) {
        if (err && (err.name === 'AbortError' || /cancel/i.test(err.message || ''))) return;
        console.error('Error al compartir expediente:', err);
        showToast(`No se pudo compartir el expediente: ${err && err.message ? err.message : 'inténtelo nuevamente.'}`);
      }
    }

    /* === MEDICIONES POR PINZA === */
    function setMedicionSistema(sys) {
      medSistema = sys;
      ['1F', '2F', '3F'].forEach(k => document.getElementById('sys-btn-' + k.toLowerCase()).classList.toggle('active', k === sys));
      document.getElementById('wrap-il2').style.display = (sys === '2F' || sys === '3F') ? 'block' : 'none';
      document.getElementById('wrap-il3').style.display = (sys === '3F') ? 'block' : 'none';
      const vInp = document.getElementById('med-voltaje');
      if (sys === '1F') vInp.value = 120;
      if (sys === '2F') vInp.value = 240;
      if (sys === '3F') vInp.value = 208;
      syncVoltajeKv('V');
    }

    function syncVoltajeKv(origin) {
      const vInp = document.getElementById('med-voltaje');
      const kvInp = document.getElementById('med-kv');
      if (origin === 'V') {
        const v = parseFloat(vInp.value) || 0;
        kvInp.value = (v / 1000).toFixed(3);
      } else {
        const kv = parseFloat(kvInp.value) || 0;
        vInp.value = Math.round(kv * 1000);
      }
    }

    function syncHorasFromCenso() {
      if (!censoItems.length) {
        showToast('Aún no hay equipos en el censo para promediar horas.');
        return;
      }
      const totalW = censoItems.reduce((a, b) => a + b.watts * b.cant, 0);
      const weightedHours = censoItems.reduce((a, b) => a + (b.watts * b.cant * b.horasDia), 0) / Math.max(1, totalW);
      document.getElementById('med-horas').value = weightedHours.toFixed(1);
      showToast(`Horas sincronizadas: ${weightedHours.toFixed(1)} h/día`);
    }

    function calcularMedicionPinza() {
      const voltaje = parseFloat(document.getElementById('med-voltaje').value) || 0;
      const kv = parseFloat(document.getElementById('med-kv').value) || (voltaje / 1000);
      const fp = Math.min(1, Math.max(0.5, parseFloat(document.getElementById('med-fp').value) || 0.90));
      const horasDia = Math.max(0.1, parseFloat(document.getElementById('med-horas').value) || 8);
      const il1 = Math.max(0, parseFloat(document.getElementById('med-il1').value) || 0);
      const il2 = medSistema !== '1F' ? Math.max(0, parseFloat(document.getElementById('med-il2').value) || 0) : 0;
      const il3 = medSistema === '3F' ? Math.max(0, parseFloat(document.getElementById('med-il3').value) || 0) : 0;
      const inMed = Math.max(0, parseFloat(document.getElementById('med-in').value) || 0);

      if (voltaje <= 0 || il1 <= 0) {
        showToast('Ingrese una tensión válida y al menos la corriente de Fase L1.');
        return;
      }

      let va = 0, inTeorico = 0, desequilibrio = 0, iProm = il1;
      if (medSistema === '1F') {
        va = voltaje * il1;
        inTeorico = il1;
        desequilibrio = 0;
      } else if (medSistema === '2F') {
        iProm = (il1 + il2) / 2;
        va = voltaje * iProm;
        inTeorico = Math.abs(il1 - il2);
        desequilibrio = iProm > 0 ? (Math.max(Math.abs(il1 - iProm), Math.abs(il2 - iProm)) / iProm) * 100 : 0;
      } else {
        iProm = (il1 + il2 + il3) / 3;
        va = Math.sqrt(3) * voltaje * iProm;
        inTeorico = Math.sqrt(Math.max(0, il1 * il1 + il2 * il2 + il3 * il3 - il1 * il2 - il2 * il3 - il1 * il3));
        const maxDev = Math.max(Math.abs(il1 - iProm), Math.abs(il2 - iProm), Math.abs(il3 - iProm));
        desequilibrio = iProm > 0 ? (maxDev / iProm) * 100 : 0;
      }

      const kva = va / 1000;
      const kw = kva * fp;
      const w = kw * 1000;
      const kvar = Math.sqrt(Math.max(0, kva * kva - kw * kw));
      const kwhDia = kw * horasDia;

      lastPinzaCalc = {
        sistema: medSistema,
        voltaje,
        kv,
        fp,
        horasDia,
        il1,
        il2,
        il3,
        inMed,
        inTeorico,
        desequilibrio,
        w,
        kw,
        kva,
        kvar,
        kwhDia
      };

      const neutralAlert = (medSistema !== '1F' && Math.abs(inMed - inTeorico) > 2.5)
        ? `<div class="alert-diag alert-warn"><strong>Alerta en Conductor Neutro:</strong> Neutro medido (${inMed.toFixed(1)} A) difiere del neutro teórico por desequilibrio (${inTeorico.toFixed(1)} A). Verifique armónicos o derivaciones a tierra.</div>`
        : `<div class="alert-diag alert-ok"><strong>Balance y Neutro Dentro de Rango:</strong> Desequilibrio entre fases de ${desequilibrio.toFixed(1)}%. Neutro medido: ${inMed.toFixed(1)} A (Teórico: ${inTeorico.toFixed(1)} A).</div>`;

      const box = document.getElementById('med-resultados-box');
      box.style.display = 'block';
      box.innerHTML = `
        <div class="card">
          <div class="card-title"><span>Resultados de Pinza (${medSistema} · ${voltaje} V / ${kv.toFixed(3)} kV)</span><span class="system-tag">I prom: ${iProm.toFixed(1)} A</span></div>
          <div class="kpi-grid-4" style="margin-top:8px;">
            <div class="kpi-card kpi-w"><div class="kpi-label">Potencia Activa (W)</div><div class="kpi-value">${w.toFixed(0)}<span class="kpi-unit">W</span></div></div>
            <div class="kpi-card kpi-kw"><div class="kpi-label">Potencia Activa (kW)</div><div class="kpi-value">${kw.toFixed(2)}<span class="kpi-unit">kW</span></div></div>
            <div class="kpi-card kpi-kva"><div class="kpi-label">Potencia Aparente</div><div class="kpi-value">${kva.toFixed(2)}<span class="kpi-unit">kVA</span></div></div>
            <div class="kpi-card kpi-kvar"><div class="kpi-label">Potencia Reactiva</div><div class="kpi-value">${kvar.toFixed(2)}<span class="kpi-unit">kVAr</span></div></div>
          </div>
          <div class="kpi-grid-2">
            <div class="kpi-card kpi-kwh"><div class="kpi-label">Energía Diaria (${horasDia} h/d)</div><div class="kpi-value">${kwhDia.toFixed(2)}<span class="kpi-unit">kWh/día</span></div></div>
            <div class="kpi-card kpi-mes"><div class="kpi-label">Desequilibrio / Neutro</div><div class="kpi-value">${desequilibrio.toFixed(1)}%<span class="kpi-unit">N: ${inMed.toFixed(1)}A</span></div></div>
          </div>
          ${neutralAlert}
          <div style="margin-top:11px;">
            <button type="button" class="btn btn-primary" onclick="attachPinzaToCensoUser()">+ Adjuntar Medición al Usuario del Censo &#128279;</button>
          </div>
        </div>
      `;
    }

    function attachPinzaToCensoUser() {
      if (!lastPinzaCalc) return;
      attachedPinza = {
        ...lastPinzaCalc,
        vinculadoA: getSubscriberReferenceLabel()
      };
      syncTargetUserBanner();
      if (activeExpediente) {
        activeExpediente.pinza = { ...attachedPinza };
        localStorage.setItem(STORAGE_KEYS.EXPEDIENTES, JSON.stringify(expedientes));
        renderExpedienteDetail(activeExpediente);
      }
      showToast('Medición por pinza adjuntada al usuario del censo.');
      switchMainTab('tab-censo');
    }

    function limpiarMediciones() {
      ['med-il1', 'med-il2', 'med-il3', 'med-in'].forEach(id => document.getElementById(id).value = '');
      document.getElementById('med-resultados-box').style.display = 'none';
      lastPinzaCalc = null;
    }

    /* === CATALOGO DE EQUIPOS === */
    function filterCatalog(cat, btn) {
      activeFilter = cat;
      document.querySelectorAll('#bib-chips .chip').forEach(c => c.classList.remove('active'));
      if (btn) btn.classList.add('active');
      renderCatalog();
    }

    function renderCatalog() {
      const q = (document.getElementById('bib-search')?.value || '').trim().toLowerCase();
      const filtered = catalogData.filter(eq => {
        const matchText = !q || eq.nombre.toLowerCase().includes(q);
        if (!matchText) return false;
        if (activeFilter === 'todos') return true;
        if (activeFilter === '110V') return eq.voltios === 110;
        if (activeFilter === '220V') return eq.voltios === 220;
        return eq.categoria === activeFilter;
      });
      document.getElementById('bib-total-badge').textContent = `${filtered.length} equipos`;
      const cont = document.getElementById('bib-list-container');
      if (!filtered.length) {
        cont.innerHTML = '<div class="empty-state">No se encontraron equipos con ese filtro.</div>';
        return;
      }
      cont.innerHTML = filtered.map(eq => `
        <div class="list-item">
          <div class="list-item-info">
            <h4>${eq.nombre}</h4>
            <div class="list-item-meta"><span>${eq.watts} W</span><span>F.P. ${eq.fp.toFixed(2)}</span></div>
          </div>
          <span class="tag-v ${eq.voltios === 220 ? 'tag-220' : 'tag-110'}">${eq.voltios} V</span>
        </div>
      `).join('');
    }

    function addCatalogEquipment() {
      const nombre = document.getElementById('new-eq-nombre').value.trim();
      const watts = parseFloat(document.getElementById('new-eq-watts').value);
      const voltios = Number(document.getElementById('new-eq-volt').value);
      const fp = Math.min(1, Math.max(0.5, parseFloat(document.getElementById('new-eq-fp').value) || 0.90));
      const categoria = document.getElementById('new-eq-cat').value;
      if (!nombre || !watts || watts <= 0) {
        showToast('Complete el nombre y la potencia en vatios.');
        return;
      }
      catalogData.push({ id: Date.now(), nombre, watts, voltios, fp, categoria });
      localStorage.setItem(STORAGE_KEYS.CATALOG, JSON.stringify(catalogData));
      document.getElementById('new-eq-nombre').value = '';
      document.getElementById('new-eq-watts').value = '';
      populateEquipoSelect();
      goBibSubtab(1);
      showToast('Equipo guardado en el catálogo.');
    }

    /* === EXPEDIENTES E HISTORIAL === */
    function toggleAdminMode() {
      if (adminUnlocked) {
        adminUnlocked = false;
        updateAdminBarUI();
        renderExpedientes();
        showToast('Modo Lectura activado.');
      } else {
        document.getElementById('admin-pin-input').value = '';
        const bioWrap = document.getElementById('admin-bio-unlock-wrap');
        if (bioWrap) {
          bioWrap.style.display = (inspectorConfig && inspectorConfig.bioEnabled) ? 'block' : 'none';
        }
        document.getElementById('admin-modal').classList.add('open');
      }
    }
    function closeAdminModal() { document.getElementById('admin-modal').classList.remove('open'); }
    async function confirmAdminPin() {
      const entered = document.getElementById('admin-pin-input').value.trim();
      if (await verifyStoredPin(entered)) {
        adminUnlocked = true;
        closeAdminModal();
        updateAdminBarUI();
        renderExpedientes();
        showToast('Modo Administrador desbloqueado.');
      } else {
        showToast('PIN incorrecto.');
      }
    }
    async function unlockAdminWithBiometrics() {
      if (!inspectorConfig || !inspectorConfig.bioEnabled) return;
      const ok = await verifyDeviceBiometric();
      if (ok) {
        adminUnlocked = true;
        closeAdminModal();
        updateAdminBarUI();
        renderExpedientes();
        showToast('Desbloqueado con huella digital.');
      } else {
        showToast('No se pudo verificar la huella. Use su PIN.');
      }
    }
    function updateAdminBarUI() {
      const bar = document.getElementById('admin-bar');
      const txt = document.getElementById('admin-status-text');
      const btn = document.getElementById('btn-admin-toggle');
      bar.classList.toggle('unlocked', adminUnlocked);
      txt.innerHTML = adminUnlocked ? '&#128275; Modo Administrador Activo' : '&#128274; Modo Lectura';
      btn.textContent = adminUnlocked ? 'Bloquear' : 'Activar Admin';
    }

    function openExpedienteFromHistory(idx) {
      const exp = expedientes[idx];
      if (!exp) return;
      activeExpediente = exp;
      renderExpedienteDetail(exp);
      switchMainTab('tab-censo');
      goCensoStep(3);
    }

    function deleteExpediente(idx) {
      if (!adminUnlocked) return;
      expedientes.splice(idx, 1);
      localStorage.setItem(STORAGE_KEYS.EXPEDIENTES, JSON.stringify(expedientes));
      renderExpedientes();
      showToast('Expediente eliminado.');
    }

    function exportBackupJSON() {
      const payload = { app: 'Censo - Gestión de Energía', version: '2.0.0', exportedAt: new Date().toISOString(), catalogData, expedientes };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a'); a.href = url; a.download = `respaldo-censo-${new Date().toISOString().slice(0,10)}.json`;
      document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
      showToast('Respaldo generado. Guárdelo en un lugar seguro.');
    }

    function importBackupJSON(input) {
      const file = input.files && input.files[0]; if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const data = JSON.parse(reader.result);
          if (!data || data.app !== 'Censo - Gestión de Energía' || !Array.isArray(data.expedientes) || !Array.isArray(data.catalogData)) throw new Error('Formato inválido');
          if (!confirm(`Se importarán ${data.expedientes.length} expedientes y ${data.catalogData.length} equipos. Esta operación reemplazará los datos actuales. ¿Desea continuar?`)) return;
          expedientes = data.expedientes; catalogData = data.catalogData;
          localStorage.setItem(STORAGE_KEYS.EXPEDIENTES, JSON.stringify(expedientes));
          localStorage.setItem(STORAGE_KEYS.CATALOG, JSON.stringify(catalogData));
          renderExpedientes(); renderCatalog(); populateEquipoSelect();
          showToast('Respaldo restaurado correctamente.');
        } catch (err) { showToast('El archivo no es un respaldo válido de Censo.'); }
        finally { input.value = ''; }
      };
      reader.readAsText(file);
    }

    function renderExpedientes() {
      const q = (document.getElementById('hist-search')?.value || '').trim().toLowerCase();
      const filtered = expedientes.map((ex, idx) => ({ ex, idx })).filter(({ ex }) =>
        !q ||
        ex.nombre.toLowerCase().includes(q) ||
        ex.contrato.toLowerCase().includes(q) ||
        ex.aviso.toLowerCase().includes(q)
      );

      document.getElementById('hist-count').textContent = `${filtered.length} inspecciones`;
      const cont = document.getElementById('hist-list-container');
      if (!filtered.length) {
        cont.innerHTML = '<div class="empty-state">No hay expedientes registrados aún en este dispositivo.</div>';
        return;
      }

      cont.innerHTML = filtered.map(({ ex, idx }) => `
        <div class="list-item" style="flex-direction:column; align-items:stretch;">
          <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px;">
            <div class="list-item-info">
              <h4>${ex.nombre}</h4>
              <div class="list-item-meta">
                <span><strong>${ex.id}</strong></span>
                <span>Contrato: ${ex.contrato}</span>
                <span>Aviso: ${ex.aviso}</span>
              </div>
              <div class="list-item-meta" style="margin-top:4px;">
                <span>Censo: <strong>${ex.totalW.toLocaleString('es-VE')} W · ${ex.totalKva.toFixed(2)} kVA · ${ex.kwhDia.toFixed(2)} kWh/d</strong></span>
                ${ex.pinza ? `<span class="pill-status">Pinza vinculada</span>` : ''}
              </div>
            </div>
            <span style="font-size:0.69rem; color:var(--md-outline); white-space:nowrap;">${ex.fecha}</span>
          </div>
          <div class="inspector-tag-box" style="display:flex; align-items:center; justify-content:space-between; gap:8px;">
            <span>Inspector: <span class="inspector-tag-name">${ex.inspectorNombre}</span> (<span class="inspector-tag-num">#${ex.inspectorPersonal}</span>)</span>
            <div style="display:flex; gap:6px;">
              <button type="button" class="btn btn-primary btn-sm" onclick="openExpedienteFromHistory(${idx})">Ver detalles</button>
              ${adminUnlocked ? `<button type="button" class="btn btn-danger-soft btn-sm" onclick="deleteExpediente(${idx})">Eliminar</button>` : ''}
            </div>
          </div>
        </div>
      `).join('');
    }

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') appWasBackgrounded = true;
      else if (appWasBackgrounded && inspectorConfig && !document.getElementById('setup-gate').classList.contains('active')) { appWasBackgrounded = false; lockApplication(true); }
    });

    document.addEventListener('DOMContentLoaded', () => {
      checkInitialSetupGate();
      populateEquipoSelect();
      renderCatalog();
      renderExpedientes();
      syncTargetUserBanner();
      document.getElementById('app-lock-pin')?.addEventListener('input', e => { e.target.value = e.target.value.replace(/[^0-9]/g, '').slice(0, 4); });
      document.getElementById('admin-pin-input')?.addEventListener('input', e => { e.target.value = e.target.value.replace(/[^0-9]/g, '').slice(0, 4); });
    });

// Expose handlers used by the existing inline HTML controls.
window.addCatalogEquipment = addCatalogEquipment;
window.addEquipoToCenso = addEquipoToCenso;
window.adjustQty = adjustQty;
window.attachPinzaToCensoUser = attachPinzaToCensoUser;
window.buildComparisonBlock = buildComparisonBlock;
window.calcularMedicionPinza = calcularMedicionPinza;
window.checkInitialSetupGate = checkInitialSetupGate;
window.clearAttachedPinza = clearAttachedPinza;
window.closeAdminModal = closeAdminModal;
window.closeInspectorModal = closeInspectorModal;
window.computeCensoTotals = computeCensoTotals;
window.confirmAdminPin = confirmAdminPin;
window.deleteExpediente = deleteExpediente;
window.exportBackupJSON = exportBackupJSON;
window.exportExpedientePDF = exportExpedientePDF;
window.filterCatalog = filterCatalog;
window.finalizarYGuardarCenso = finalizarYGuardarCenso;
window.getSubscriberReferenceLabel = getSubscriberReferenceLabel;
window.goBibSubtab = goBibSubtab;
window.goCensoStep = goCensoStep;
window.handleAvisoInput = handleAvisoInput;
window.handleContratoInput = handleContratoInput;
window.handleContratoTipoChange = handleContratoTipoChange;
window.handleMeterPhotoUpload = handleMeterPhotoUpload;
window.handleSetupPersonalInput = handleSetupPersonalInput;
window.handleSetupPinInput = handleSetupPinInput;
window.handleSheetPhotosUpload = handleSheetPhotosUpload;
window.takeSheetPhoto = takeSheetPhoto;
window.pickSheetPhoto = pickSheetPhoto;
window.shareSheetPhotosPDF = shareSheetPhotosPDF;
window.regenerateSheetPhotosPDF = regenerateSheetPhotosPDF;
window.hashPin = hashPin;
window.importBackupJSON = importBackupJSON;
window.limpiarMediciones = limpiarMediciones;
window.lockApplication = lockApplication;
window.openExpedienteFromHistory = openExpedienteFromHistory;
window.openInspectorModal = openInspectorModal;
window.populateEquipoSelect = populateEquipoSelect;
window.registerDeviceBiometric = registerDeviceBiometric;
window.removeCensoItem = removeCensoItem;
window.removeSheetPhoto = removeSheetPhoto;
window.renderCatalog = renderCatalog;
window.renderCensoItems = renderCensoItems;
window.renderExpedienteDetail = renderExpedienteDetail;
window.renderExpedientes = renderExpedientes;
window.saveInitialInspectorConfig = saveInitialInspectorConfig;
window.saveUpdatedInspectorConfig = saveUpdatedInspectorConfig;
window.setMedicionSistema = setMedicionSistema;
window.shareExpedienteWhatsApp = shareExpedienteWhatsApp;
window.showToast = showToast;
window.switchMainTab = switchMainTab;
window.syncHorasFromCenso = syncHorasFromCenso;
window.syncTargetUserBanner = syncTargetUserBanner;
window.syncVoltajeKv = syncVoltajeKv;
window.toggleAdminMode = toggleAdminMode;
window.toggleEditBiometric = toggleEditBiometric;
window.toggleSetupBiometric = toggleSetupBiometric;
window.toggleSinAviso = toggleSinAviso;
window.toggleSinContrato = toggleSinContrato;
window.unlockAdminWithBiometrics = unlockAdminWithBiometrics;
window.unlockApplicationWithBiometrics = unlockApplicationWithBiometrics;
window.unlockApplicationWithPin = unlockApplicationWithPin;
window.updateAdminBarUI = updateAdminBarUI;
window.updateBioToggleUI = updateBioToggleUI;
window.updateDireccionCounter = updateDireccionCounter;
window.updateInspectorUI = updateInspectorUI;
window.updateSelectedEquipoPreview = updateSelectedEquipoPreview;
window.validateStep1AndNext = validateStep1AndNext;
window.verifyDeviceBiometric = verifyDeviceBiometric;
window.verifyStoredPin = verifyStoredPin;
