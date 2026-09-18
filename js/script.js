// === REGISTO DO SERVICE WORKER ===
if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('./sw.js')
            .then((reg) => console.log('Service Worker registado com sucesso!', reg))
            .catch((err) => console.log('Erro ao registar o Service Worker:', err));
    });
}

// === CONFIGURAÇÃO INICIAL ===
const defaultConfig = { haptic: true, voice: 'hellen', playbackRate: '1.0' };
let configUsuario = { ...defaultConfig, ...JSON.parse(localStorage.getItem('lefran_config') || '{}') };

const toggleHaptic = document.getElementById('toggle-haptic');
const selectVoice = document.getElementById('voice-select');
const speedSlider = document.getElementById('speed-slider');
const settingsModal = document.getElementById('settings-modal');
const settingsToggle = document.getElementById('settings-toggle');
const closeModal = document.getElementById('close-modal');
const btnInstall = document.getElementById('btn-install');
const themeToggleBtn = document.getElementById('theme-toggle');
const metaThemeColor = document.getElementById('meta-theme-color');
const btnCopy = document.getElementById('btn-copy');
const btnShare = document.getElementById('btn-share');
const grid = document.getElementById('keyboard-grid');
const visor = document.getElementById('display');
const btnTranscribe = document.getElementById('btn-transcribe');
const btnStopAudio = document.getElementById('btn-stop-audio');
const infoCard = document.getElementById('info-fonema-card');
const info = {
    fonema: document.getElementById('info-fonema'),
    saida: document.getElementById('info-saida'),
    modo: document.getElementById('info-modo'),
    ponto: document.getElementById('info-ponto'),
    vozeamento: document.getElementById('info-vozeamento')
};

let sequenciaDigitada = [];
let tocandoAudioGlobal = false;
let wakeLock = null;
let currentAudio = null;
let currentAudioEndResolver = null;
let ultimaTeclaClicada = null;
let mapBotoesTeclado = {};
let deferredPrompt = null;

function persistConfig() {
    localStorage.setItem('lefran_config', JSON.stringify(configUsuario));
}

function aplicarVelocidadeAudio(valor) {
    const velocidadeNumerica = Number.parseFloat(valor);
    const velocidade = Number.isFinite(velocidadeNumerica) && velocidadeNumerica > 0 ? velocidadeNumerica : 1.0;
    const valorFormatado = velocidade.toFixed(1);

    configUsuario.playbackRate = valorFormatado;
    if (speedSlider) {
        speedSlider.value = valorFormatado;
    }

    if (currentAudio) {
        currentAudio.playbackRate = velocidade;
    }

    persistConfig();
    return velocidade;
}

function sincronizarControlesVelocidade() {
    if (!speedSlider) return;

    speedSlider.min = '0.6';
    speedSlider.max = '3.0';
    speedSlider.step = '0.1';
    speedSlider.value = String(configUsuario.playbackRate || '1.0');

    if (!window.__lefranRangeListenersAttached) {
        const tratarSlider = (event) => {
            if (!(event.target instanceof HTMLInputElement) || event.target.type !== 'range') {
                return;
            }
            const velocidade = aplicarVelocidadeAudio(event.target.value);
            if (currentAudio) {
                currentAudio.playbackRate = velocidade;
            }
        };

        speedSlider.addEventListener('input', tratarSlider);
        speedSlider.addEventListener('change', tratarSlider);
        window.__lefranRangeListenersAttached = true;
    }
}

function vibrarTecla() {
    if (configUsuario.haptic && navigator.vibrate) {
        navigator.vibrate(30);
    }
}

function abrirConfiguracoes() {
    if (settingsModal) {
        settingsModal.style.display = 'flex';
    }
}

function fecharConfiguracoes() {
    if (settingsModal) {
        settingsModal.style.display = 'none';
    }
}

function aplicarTema() {
    const dark = document.body.getAttribute('data-theme') === 'dark';
    if (themeToggleBtn) {
        themeToggleBtn.innerText = dark ? '☀️' : '🌙';
    }
    if (metaThemeColor) {
        metaThemeColor.setAttribute('content', dark ? '#1a2733' : '#fce4ec');
    }
}

function atualizarVisor() {
    visor.value = sequenciaDigitada.join('');
}

function limparSelecao() {
    if (ultimaTeclaClicada) {
        ultimaTeclaClicada.classList.remove('selected');
    }
    ultimaTeclaClicada = null;
}

function setVisorSelectionIfFocused(indexNoVisor, length) {
    if (!visor || document.activeElement !== visor || indexNoVisor < 0) return;
    visor.setSelectionRange(indexNoVisor, indexNoVisor + length);
}

function removerEfeitosKaraoke() {
    Object.values(mapBotoesTeclado).forEach((btn) => btn.classList.remove('playing-karaoke'));
    if (visor && document.activeElement === visor) {
        visor.setSelectionRange(0, 0);
    }
}

function triggerInfoPulse() {
    infoCard.classList.remove('pulse-card');
    void infoCard.offsetWidth;
    infoCard.classList.add('pulse-card');
}

function resetarBotoesAudio() {
    btnTranscribe.innerText = 'Ouvir Sequência';
    btnTranscribe.disabled = false;
    btnStopAudio.style.display = 'none';
    removerEfeitosKaraoke();
    tocandoAudioGlobal = false;
}

function persistirEstado() {
    configUsuario.haptic = !!toggleHaptic?.checked;
    if (selectVoice) {
        configUsuario.voice = selectVoice.value || 'hellen';
    }
    if (speedSlider) {
        configUsuario.playbackRate = speedSlider.value || '1.0';
    }
    persistConfig();
}

// === CONFIGURAÇÕES INICIAIS ===
if (toggleHaptic) {
    toggleHaptic.checked = configUsuario.haptic;
}

if (selectVoice) {
    selectVoice.value = configUsuario.voice || 'hellen';
}

sincronizarControlesVelocidade();

if (settingsToggle) {
    settingsToggle.addEventListener('click', abrirConfiguracoes);
}

if (closeModal) {
    closeModal.addEventListener('click', () => {
        fecharConfiguracoes();
        persistirEstado();
    });
}

if (themeToggleBtn) {
    themeToggleBtn.addEventListener('click', () => {
        vibrarTecla();
        const dark = document.body.getAttribute('data-theme') === 'dark';
        document.body.toggleAttribute('data-theme', !dark);
        document.body.setAttribute('data-theme', dark ? '' : 'dark');
        aplicarTema();
    });
}

if (btnInstall) {
    window.addEventListener('beforeinstallprompt', (event) => {
        event.preventDefault();
        deferredPrompt = event;
        btnInstall.style.display = 'block';
    });

    btnInstall.addEventListener('click', async () => {
        if (!deferredPrompt) return;
        deferredPrompt.prompt();
        const { outcome } = await deferredPrompt.userChoice;
        if (outcome === 'accepted') {
            btnInstall.style.display = 'none';
        }
        deferredPrompt = null;
    });
}

// === WAKE LOCK ===
async function requestWakeLock() {
    if ('wakeLock' in navigator && !wakeLock) {
        try {
            wakeLock = await navigator.wakeLock.request('screen');
        } catch (err) {
            // Ignora falhas de Wake Lock em navegadores que não o suportam.
        }
    }
}

document.addEventListener('visibilitychange', () => {
    if (wakeLock !== null && document.visibilityState === 'visible') {
        requestWakeLock();
    }
});

document.body.addEventListener('touchstart', () => requestWakeLock(), { once: true });

// === MAPA DE ÁUDIOS ===
const BASE_AUDIO_PATH = './audio/';
const AUDIO_FALLBACK_TIMEOUT_MS = 1200;
const localAudioMap = {
    p: { hellen: ['P Hellen 2.m4a', 'P Hellen 3.m4a', 'P Hellen 1.m4a'], mat: ['P Mat 1.m4a', 'P Mat 2.m4a', 'P Mat 3.m4a'] },
    t: { hellen: ['T Hellen 1.m4a', 'T Hellen 2.m4a', 'T Hellen 3.m4a'], mat: ['T Mat 1.m4a', 'T Mat 2.m4a', 'T Mat 3.m4a'] },
    k: { hellen: ['K Hellen 1.m4a', 'K Hellen 2.m4a', 'K Hellen 3.m4a'], mat: ['K Mat 1.m4a', 'K Mat 2.m4a', 'K Mat 3.m4a'] },
    b: { hellen: ['B Hellen 1.m4a', 'B Hellen 2.m4a', 'B Hellen 3.m4a'], mat: ['B Mat 1.m4a', 'B Mat 2.m4a', 'B Mat 3.m4a'] },
    d: { hellen: ['D Hellen 2.m4a', 'D Hellen 2.m4a', 'D Hellen 2.m4a'], mat: ['D Mat 1.m4a', 'D Mat 2.m4a', 'D Mat 3.m4a'] },
    g: { hellen: ['G Hellen 1.m4a', 'G Hellen 2.m4a', 'G Hellen 3.m4a'], mat: ['G Mat 1.m4a', 'G Mat 2.m4a', 'G Mat 3.m4a'] },
    m: { hellen: ['M Hellen 1.m4a', 'M Hellen 2.m4a', 'M Hellen 3.m4a'], mat: ['M Mat 1.m4a', 'M Mat 2.m4a', 'M Mat 3.m4a'] },
    n: { hellen: ['N Hellen 1.m4a', 'N Hellen 2.m4a', 'N Hellen 3.m4a'], mat: ['N Mat 1.m4a', 'N Mat 2.m4a', 'N Mat 3.m4a'] },
    'ɲ': { hellen: ['ɲ Hellen 1.m4a', 'ɲ Hellen 2.m4a', 'ɲ Hellen 3.m4a'], mat: ['ɲ Mat 1.m4a', 'ɲ Mat 2.m4a', 'ɲ Mat 3.m4a'] },
    f: { hellen: ['F Hellen 1.m4a', 'F Hellen 2.m4a', 'F Hellen 3.m4a'], mat: ['F Mat 1.m4a', 'F Mat 2.m4a', 'F Mat 3.m4a'] },
    v: { hellen: ['V Hellen 1.m4a', 'V Hellen 2.m4a', 'V Hellen 2(1).m4a'], mat: ['V mat 1.m4a', 'V Mat 2.m4a', 'V Mat 3.m4a'] },
    s: { hellen: ['S Hellen 1.m4a', 'S Hellen 2.m4a', 'S Hellen 3.m4a'], mat: ['S Mat 1.m4a', 'S Mat 2.m4a', 'S Mat 3.m4a'] },
    z: { hellen: ['Z Hellen 1.m4a', 'Z Hellen 2.m4a', 'Z Hellen 3.m4a'], mat: ['Z Mat 1.m4a', 'Z Mat 2.m4a', 'Z Mat 3.m4a'] },
    'ʃ': { hellen: ['ʃ Hellen 1.m4a', 'ʃ Hellen 2.m4a', 'ʃ Hellen 3.m4a'], mat: ['ʃ Mat 1.m4a', 'ʃ Mat 2.m4a', 'ʃ Mat 3.m4a'] },
    'ʒ': { hellen: ['ʒ Hellen 1.m4a', 'ʒ Hellen 2.m4a', 'ʒ Hellen 3.m4a'], mat: ['ʒ Mat 1.m4a', 'ʒ Mat 2.m4a', 'ʒ Mat 3.m4a'] },
    l: { hellen: ['l Hellen 1.m4a', 'l Hellen 2.m4a', 'l Hellen 3.m4a'], mat: ['l Mat 1.m4a', 'L Mat 2.m4a', 'L Mat 3.m4a'] },
    'ʎ': { hellen: ['ʎ Hellen 1.m4a', 'ʎ Hellen 2.m4a', 'ʎ Hellen 3.m4a'], mat: ['ʎ Mat 1.m4a', 'ʎ Mat 2.m4a', 'ʎ Mat 3.m4a'] },
    r: { hellen: ['r Hellen 1(1).m4a', 'r Hellen 2(1).m4a', 'r Hellen 3(1).m4a'], mat: ['r Mat 1(1).m4a', 'r Mat 2(1).m4a', 'r Mat 3(1).m4a'] },
    R: { hellen: ['R Hellen 1.m4a', 'R Hellen 2.m4a', 'R Hellen 3.m4a'], mat: ['R Mat 1.m4a', 'R Mat 2.m4a', 'R Mat 3.m4a'] },
    'ɻ': { hellen: ['ɻ Hellen 1.m4a', 'ɻ Hellen 2.m4a', 'ɻ Hellen 3.m4a'], mat: ['ɻ Mat 1.m4a', 'ɻ Mat 2.m4a', 'ɻ Mat 3.m4a'] },
    x: { hellen: ['x Hellen 1.m4a', 'x Hellen 2.m4a', 'x Hellen 3.m4a'], mat: ['X Mat 1.m4a', 'X Mat 2.m4a', 'X Mat 3.m4a', 'X Mat 4.m4a'] },
    'tʃ': { hellen: ['tʃ Hellen 1.m4a', 'tʃ Hellen 2.m4a', 'tʃ Hellen 3.m4a'], mat: ['tʃ Mat 1.m4a', 'tʃ Mat 2.m4a'] },
    'dʒ': { hellen: ['dʒ Hellen 1.m4a', 'dʒ Hellen 2.m4a', 'dʒ Hellen 3.m4a'], mat: ['dʒ Mat 1.m4a', 'dʒ mat 2.m4a', 'dʒ Mat 3.m4a'] },
    y: { hellen: ['Y Hellen 1.m4a', 'Y Hellen 2.m4a', 'Y Hellen 3.m4a'], mat: ['Y Mat  1.m4a', 'Y Mat 2.m4a', 'Y Mat 3.m4a'] },
    w: { hellen: ['W Hellen 1.m4a', 'W Hellen 2.m4a', 'W Hellen 3.m4a'], mat: ['W Mat 1.m4a', 'W Mat 2.m4a', 'W Mat 3.m4a'] },
    a: { hellen: ['A Hellen 1.m4a', 'A Hellen 2.m4a', 'A Hellen 3.m4a'], mat: ['a Mat 1.m4a', 'A Mat 2.m4a', 'a Mat 3.m4a'] },
    e: { hellen: ['e Hellen 1.m4a', 'e Hellen 2.m4a', 'e Hellen 3.m4a'], mat: ['e Mat 1.m4a', 'e Mat 2.m4a', 'e Mat 3.m4a'] },
    'ɛ': { hellen: ['ɛ Hellen 1.m4a', 'ɛ Hellen 2.m4a', 'ɛ Hellen 3.m4a'], mat: ['ɛ Mat 1.m4a', 'ɛ Mat 2.m4a', 'ɛ Mat 3.m4a'] },
    i: { hellen: ['I Hellen 1.m4a', 'I Hellen 2.m4a', 'I Hellen 3.m4a'], mat: ['i Mat 1.m4a', 'i Mat 2.m4a', 'I Mat 3.m4a'] },
    o: { hellen: ['O Hellen 3.m4a', 'O Hellen 2.m4a', 'O Hellen 1.m4a'], mat: ['O Mat 1.m4a', 'O mat 2.m4a', 'O Mat 3.m4a'] },
    'ɔ': { hellen: ['ɔ Hellen 1.m4a', 'ɔ Hellen 2.m4a', 'ɔ Hellen 3.m4a'], mat: ['ɔ Mat 1.m4a', 'ɔ Mat 2.m4a', 'ɔ mat 3.m4a'] },
    u: { hellen: ['U Hellen 1.m4a', 'U Hellen 2.m4a', 'U Hellen 2(1).m4a'], mat: ['U mat 1.m4a', 'U Mat 2.m4a', 'U mar 3.m4a'] },
    'ĩ': { hellen: ['ĩ Hellen 1.m4a', 'ĩ Hellen 2.m4a', 'ĩ Hellen 3.m4a'], mat: ['ĩ Mat 1.m4a', 'ĩ Mat 2.m4a', 'ĩ Mat 3.m4a'] },
    'ẽ': { hellen: ['ẽ Hellen 1.m4a', 'ẽ Hellen 2.m4a', 'ẽ Hellen 3.m4a'], mat: ['ẽ Mat 1.m4a', 'ẽ Mat 2.m4a', 'ẽ Mat 3.m4a'] },
    'ã': { hellen: ['ã Hellen 1.m4a', 'ã Hellen 2.m4a', 'ã Hellen 3.m4a'], mat: ['ã Mat 1.m4a', 'ã Mat 2.m4a', 'ã Mat 3.m4a'] },
    'õ': { hellen: ['õ Hellen 1.m4a', 'õ Hellen 2.m4a', 'õ Hellen 3.m4a'], mat: ['õ Mat 1.m4a', 'õ Mat 2.m4a', 'Õ Mat 3.m4a'] },
    'ũ': { hellen: ['ũ Hellen 1.m4a', 'ũ Hellen 2.m4a', 'ũ Hellen 3.m4a'], mat: ['ũ Mat 1.m4a', 'ũ Mat 2.m4a', 'ũ Mat 3.m4a'] }
};

function normalizeVoice(voice) {
    if (!voice) return 'hellen';
    const normalized = voice.toString().trim().toLowerCase();
    if (normalized === 'math') return 'mat';
    if (normalized === 'mat' || normalized === 'hellen') return normalized;
    return 'hellen';
}

function getAudioFileForChar(char, voice) {
    const normalizedVoice = normalizeVoice(voice);
    const entry = localAudioMap[char];
    if (!entry) return null;
    if (entry[normalizedVoice]?.length) return entry[normalizedVoice][0];
    const fallback = normalizedVoice === 'hellen' ? 'mat' : 'hellen';
    if (entry[fallback]?.length) return entry[fallback][0];
    return null;
}

function getPlaybackRate() {
    const valore = Number.parseFloat(speedSlider?.value || '1.0');
    return Number.isFinite(valore) && valore > 0 ? valore : 1.0;
}

const fonemasPTBR = {
    p: { arquivo: 'p.mp3' },
    b: { arquivo: 'b.mp3' },
    t: { arquivo: 't.mp3' },
    d: { arquivo: 'd.mp3' },
    k: { arquivo: 'k.mp3' },
    g: { arquivo: 'g.mp3' },
    m: { arquivo: 'm.mp3' },
    n: { arquivo: 'n.mp3' },
    'ɲ': { arquivo: 'nh.mp3' },
    f: { arquivo: 'f.mp3' },
    v: { arquivo: 'v.mp3' },
    s: { arquivo: 's.mp3' },
    z: { arquivo: 'z.mp3' },
    'ʃ': { arquivo: 'esh.mp3' },
    'ʒ': { arquivo: 'ezh.mp3' },
    'tʃ': { arquivo: 'tch.mp3' },
    'dʒ': { arquivo: 'dj.mp3' },
    l: { arquivo: 'l.mp3' },
    'ʎ': { arquivo: 'lh.mp3' },
    r: { arquivo: 'r_tepe.mp3' },
    R: { arquivo: 'r_forte.mp3' },
    'ɻ': { arquivo: 'r_retroflexo.mp3' },
    i: { arquivo: 'i.mp3' },
    e: { arquivo: 'e_fechado.mp3' },
    'ɛ': { arquivo: 'e_aberto.mp3' },
    a: { arquivo: 'a.mp3' },
    'ɔ': { arquivo: 'o_aberto.mp3' },
    o: { arquivo: 'o_fechado.mp3' },
    u: { arquivo: 'u.mp3' },
    'ĩ': { arquivo: 'im.mp3' },
    'ẽ': { arquivo: 'em.mp3' },
    'ã': { arquivo: 'am.mp3' },
    'õ': { arquivo: 'om.mp3' },
    'ũ': { arquivo: 'um.mp3' },
    y: { arquivo: 'y.mp3' },
    w: { arquivo: 'w.mp3' },
    x: { arquivo: 'x.mp3' }
};

const layoutExato = [
    [
        { char: 'p', bg: '#f26896', text: '#fff' }, { char: 't', bg: '#5f95f4', text: '#fff' }, { char: 'k', bg: '#95dbe5', text: '#2a3b5c' },
        { char: 'b', bg: '#a58bef', text: '#fff' }, { char: 'd', bg: '#5dbbf6', text: '#fff' }, { char: 'g', bg: '#aee7c2', text: '#2a3b5c' },
        { char: 'm', bg: '#5bb7f6', text: '#fff' }, { char: 'n', bg: '#97dbe2', text: '#2a3b5c' }
    ],
    [
        { char: 'ɲ', bg: '#b2e8c0', text: '#2a3b5c' }, { char: 'f', bg: '#eef69c', text: '#2a3b5c' }, { char: 's', bg: '#fbd093', text: '#2a3b5c' },
        { char: 'ʃ', bg: '#a389ec', text: '#fff' }, { char: 'v', bg: '#fce891', text: '#2a3b5c' }, { char: 'z', bg: '#f9b6a1', text: '#2a3b5c' },
        { char: 'ʒ', bg: '#5e95f4', text: '#fff' }, { char: 'l', bg: '#fef18f', text: '#2a3b5c' }
    ],
    [
        { char: 'ʎ', bg: '#fdd594', text: '#2a3b5c' }, { char: 'r', bg: '#fabfa4', text: '#2a3b5c' }, { char: 'R', bg: '#faaacb', text: '#2a3b5c' },
        { char: 'ɻ', bg: '#ffb7b2', text: '#2a3b5c' }, { char: 'x', bg: '#ffb7b2', text: '#2a3b5c' }, { char: 'tʃ', bg: '#b5ead7', text: '#2a3b5c' },
        { char: 'dʒ', bg: '#e2f0cb', text: '#2a3b5c' }, { char: 'y', bg: '#dcedc1', text: '#2a3b5c' }, { char: 'w', bg: '#ffdac1', text: '#2a3b5c' }
    ],
    [
        { char: 'a', bg: '#f1dae6', text: '#8b1e4e' }, { char: 'e', bg: '#a48aec', text: '#fff' }, { char: 'ɛ', bg: '#f06a9b', text: '#fff' },
        { char: 'i', bg: '#63bef5', text: '#2a3b5c' }, { char: 'o', bg: '#5f9cf3', text: '#fff' }, { char: 'ɔ', bg: '#5f9cf3', text: '#fff' },
        { char: 'u', bg: '#63bef5', text: '#2a3b5c' }
    ],
    [
        { char: 'ã', bg: '#f1dae6', text: '#8b1e4e' }, { char: 'ẽ', bg: '#f06a9b', text: '#fff' }, { char: 'ĩ', bg: '#63bef5', text: '#2a3b5c' },
        { char: 'õ', bg: '#5f9cf3', text: '#fff' }, { char: 'ũ', bg: '#63bef5', text: '#2a3b5c' }
    ],
    [
        { char: '[', bg: '#cfd8dc', text: '#2a3b5c' }, { char: ']', bg: '#cfd8dc', text: '#2a3b5c' },
        { char: '/', bg: '#eceff1', text: '#2a3b5c' }, { char: 'ˈ', bg: '#eceff1', text: '#2a3b5c' }
    ]
];

const dbFonemas = {
    p: { saida: 'Oral', modo: 'Oclusivo (plosivo)', ponto: 'Bilabial', voz: 'Surdo' },
    b: { saida: 'Oral', modo: 'Oclusivo (plosivo)', ponto: 'Bilabial', voz: 'Sonoro' },
    t: { saida: 'Oral', modo: 'Oclusivo (plosivo)', ponto: 'Linguodental', voz: 'Surdo' },
    d: { saida: 'Oral', modo: 'Oclusivo (plosivo)', ponto: 'Linguodental', voz: 'Sonoro' },
    k: { saida: 'Oral', modo: 'Oclusivo (plosivo)', ponto: 'Velar', voz: 'Surdo' },
    g: { saida: 'Oral', modo: 'Oclusivo (plosivo)', ponto: 'Velar', voz: 'Sonoro' },
    f: { saida: 'Oral', modo: 'Fricativo', ponto: 'Labiodental', voz: 'Surdo' },
    v: { saida: 'Oral', modo: 'Fricativo', ponto: 'Labiodental', voz: 'Sonoro' },
    s: { saida: 'Oral', modo: 'Fricativo', ponto: 'Alveolar', voz: 'Surdo' },
    z: { saida: 'Oral', modo: 'Fricativo', ponto: 'Alveolar', voz: 'Sonoro' },
    'ʃ': { saida: 'Oral', modo: 'Fricativo', ponto: 'Palatal', voz: 'Surdo' },
    'ʒ': { saida: 'Oral', modo: 'Fricativo', ponto: 'Palatal', voz: 'Sonoro' },
    x: { saida: 'Oral', modo: 'Fricativo', ponto: 'Velar', voz: 'Surdo' },
    m: { saida: 'Nasal', modo: 'Nasal', ponto: 'Bilabial', voz: 'Sonoro' },
    n: { saida: 'Nasal', modo: 'Nasal', ponto: 'Linguodental', voz: 'Sonoro' },
    'ɲ': { saida: 'Nasal', modo: 'Nasal', ponto: 'Palatal', voz: 'Sonoro' },
    l: { saida: 'Oral', modo: 'Lateral', ponto: 'Alveolar', voz: 'Sonoro' },
    'ʎ': { saida: 'Oral', modo: 'Lateral', ponto: 'Palatal', voz: 'Sonoro' },
    r: { saida: 'Oral', modo: 'Vibrante (Tepe)', ponto: 'Alveolar', voz: 'Sonoro' },
    R: { saida: 'Oral', modo: 'Fricativo / Vibrante', ponto: 'Velar', voz: 'Surdo/Sonoro' },
    'ɻ': { saida: 'Oral', modo: 'Aproximante (Retroflexo)', ponto: 'Alveolar', voz: 'Sonoro' },
    'tʃ': { saida: 'Oral', modo: 'Africado', ponto: 'Palato-alveolar', voz: 'Surdo' },
    'dʒ': { saida: 'Oral', modo: 'Africado', ponto: 'Palato-alveolar', voz: 'Sonoro' },
    y: { saida: 'Oral', modo: 'Aproximante (Semivogal)', ponto: 'Palatal', voz: 'Sonoro' },
    w: { saida: 'Oral', modo: 'Aproximante (Semivogal)', ponto: 'Labiovelar', voz: 'Sonoro' },
    a: { saida: 'Oral', modo: 'Vogal Aberta', ponto: 'Central', voz: 'Sonoro' },
    'ɛ': { saida: 'Oral', modo: 'Vogal Semiaberta', ponto: 'Anterior', voz: 'Sonoro' },
    e: { saida: 'Oral', modo: 'Vogal Semifechada', ponto: 'Anterior', voz: 'Sonoro' },
    i: { saida: 'Oral', modo: 'Vogal Fechada', ponto: 'Anterior', voz: 'Sonoro' },
    'ɔ': { saida: 'Oral', modo: 'Vogal Semiaberta', ponto: 'Posterior', voz: 'Sonoro' },
    o: { saida: 'Oral', modo: 'Vogal Semifechada', ponto: 'Posterior', voz: 'Sonoro' },
    u: { saida: 'Oral', modo: 'Vogal Fechada', ponto: 'Posterior', voz: 'Sonoro' },
    'ã': { saida: 'Nasal', modo: 'Vogal Aberta', ponto: 'Central', voz: 'Sonoro' },
    'ẽ': { saida: 'Nasal', modo: 'Vogal Semifechada', ponto: 'Anterior', voz: 'Sonoro' },
    'ĩ': { saida: 'Nasal', modo: 'Vogal Fechada', ponto: 'Anterior', voz: 'Sonoro' },
    'õ': { saida: 'Nasal', modo: 'Vogal Semifechada', ponto: 'Posterior', voz: 'Sonoro' },
    'ũ': { saida: 'Nasal', modo: 'Vogal Fechada', ponto: 'Posterior', voz: 'Sonoro' },
    '[': { saida: '-', modo: 'Abertura de Transcrição Fonética', ponto: '-', voz: '-' },
    ']': { saida: '-', modo: 'Fechamento de Transcrição Fonética', ponto: '-', voz: '-' },
    '/': { saida: '-', modo: 'Barra de Transcrição Fonológica', ponto: '-', voz: '-' },
    'ˈ': { saida: '-', modo: 'Marca de Acento Tônico', ponto: '-', voz: '-' }
};

async function reproduzirFonema(char, indexNoVisor = -1) {
    const config = fonemasPTBR[char];
    const voice = configUsuario.voice || 'hellen';

    if (!config || !config.arquivo) {
        if (mapBotoesTeclado[char]) {
            mapBotoesTeclado[char].classList.add('playing-karaoke');
        }
        setVisorSelectionIfFocused(indexNoVisor, char.length);
        await new Promise((resolve) => setTimeout(resolve, Math.max(120, 220 / getPlaybackRate())));
        removerEfeitosKaraoke();
        return;
    }

    const fileName = getAudioFileForChar(char, voice);
    if (!fileName) {
        console.warn('Nenhum áudio local disponível para o fonema:', char, 'voz:', voice);
        if (mapBotoesTeclado[char]) {
            mapBotoesTeclado[char].classList.add('playing-karaoke');
        }
        setVisorSelectionIfFocused(indexNoVisor, char.length);
        await new Promise((resolve) => setTimeout(resolve, Math.max(120, 220 / getPlaybackRate())));
        removerEfeitosKaraoke();
        return;
    }

    if (currentAudio) {
        currentAudio.pause();
        currentAudio.currentTime = 0;
        if (currentAudioEndResolver) {
            currentAudioEndResolver();
            currentAudioEndResolver = null;
        }
    }

    const audioUrl = new URL(BASE_AUDIO_PATH + encodeURI(fileName), window.location.href).toString();
    currentAudio = new Audio(audioUrl);
    currentAudio.preload = 'auto';
    currentAudio.playbackRate = getPlaybackRate();

    const audioEnded = new Promise((resolve, reject) => {
        let settled = false;
        const finish = (callback) => {
            if (settled) return;
            settled = true;
            removerEfeitosKaraoke();
            if (currentAudioEndResolver) {
                currentAudioEndResolver();
                currentAudioEndResolver = null;
            }
            callback();
        };

        currentAudioEndResolver = () => resolve();
        currentAudio.onended = () => finish(() => resolve());
        currentAudio.onerror = () => finish(() => reject(new Error(`Erro ao reproduzir o áudio local para o fonema: ${char} em ${audioUrl}`)));

        window.setTimeout(() => {
            if (!settled && currentAudio && currentAudio.readyState === 0) {
                finish(() => reject(new Error(`Timeout ao carregar o áudio para o fonema: ${char} em ${audioUrl}`)));
            }
        }, AUDIO_FALLBACK_TIMEOUT_MS);
    });

    currentAudio.onplay = () => {
        if (mapBotoesTeclado[char]) {
            mapBotoesTeclado[char].classList.add('playing-karaoke');
        }
        setVisorSelectionIfFocused(indexNoVisor, char.length);
    };

    try {
        await currentAudio.play();
        await audioEnded;
    } catch (error) {
        console.warn('Navegador bloqueou a reprodução automática ou erro de rede:', error);
        if (mapBotoesTeclado[char]) {
            mapBotoesTeclado[char].classList.add('playing-karaoke');
        }
        await new Promise((resolve) => setTimeout(resolve, Math.max(180, 220 / getPlaybackRate())));
        removerEfeitosKaraoke();
    } finally {
        currentAudioEndResolver = null;
    }
}

function construirTeclado() {
    grid.innerHTML = '';
    layoutExato.forEach((linha) => {
        const rowDiv = document.createElement('div');
        rowDiv.className = 'keyboard-exact-row';

        linha.forEach((teclaData) => {
            const botao = document.createElement('button');
            botao.className = 'key-exact';
            botao.innerText = teclaData.char;
            botao.style.backgroundColor = teclaData.bg;
            botao.style.color = teclaData.text;

            const fonema = dbFonemas[teclaData.char];
            botao.setAttribute('aria-label', fonema ? `Fonema ${teclaData.char}, ${fonema.modo}` : `Símbolo ${teclaData.char}`);
            mapBotoesTeclado[teclaData.char] = botao;

            botao.addEventListener('click', () => {
                vibrarTecla();
                requestWakeLock();
                sequenciaDigitada.push(teclaData.char);
                atualizarVisor();

                if (!tocandoAudioGlobal) {
                    const indice = sequenciaDigitada.join('').length - teclaData.char.length;
                    reproduzirFonema(teclaData.char, indice);
                }

                limparSelecao();
                botao.classList.add('selected');
                ultimaTeclaClicada = botao;

                if (fonema) {
                    info.fonema.innerText = `[ ${teclaData.char} ]`;
                    info.saida.innerText = fonema.saida;
                    info.modo.innerText = fonema.modo;
                    info.ponto.innerText = fonema.ponto;
                    info.vozeamento.innerText = fonema.voz;
                    triggerInfoPulse();
                }
            });

            rowDiv.appendChild(botao);
        });

        grid.appendChild(rowDiv);
    });
}

construirTeclado();

// === CONTROLOS INFERIORES ===
document.getElementById('btn-space').addEventListener('click', () => {
    vibrarTecla();
    sequenciaDigitada.push(' ');
    atualizarVisor();
    requestWakeLock();
});

document.getElementById('btn-delete').addEventListener('click', () => {
    vibrarTecla();
    sequenciaDigitada.pop();
    atualizarVisor();
    requestWakeLock();
});

document.getElementById('btn-clear').addEventListener('click', () => {
    vibrarTecla();
    sequenciaDigitada = [];
    atualizarVisor();
    limparSelecao();
    Object.values(info).forEach((item) => {
        item.innerText = '-';
    });
    btnStopAudio.click();
    requestWakeLock();
});

btnStopAudio.addEventListener('click', () => {
    vibrarTecla();
    tocandoAudioGlobal = false;
    if (currentAudio) {
        currentAudio.pause();
        currentAudio.currentTime = 0;
    }
    if (currentAudioEndResolver) {
        currentAudioEndResolver();
        currentAudioEndResolver = null;
    }
    resetarBotoesAudio();
});

btnCopy.addEventListener('click', () => {
    vibrarTecla();
    if (!sequenciaDigitada.length) return;

    navigator.clipboard.writeText(sequenciaDigitada.join('')).then(() => {
        btnCopy.classList.add('success');
        btnCopy.innerText = '✅';
        setTimeout(() => {
            btnCopy.classList.remove('success');
            btnCopy.innerText = '📋';
        }, 2000);
    }).catch(() => {
        btnCopy.innerText = '❌';
    });
});

btnShare.addEventListener('click', () => {
    vibrarTecla();
    if (!sequenciaDigitada.length) return;

    if (navigator.share) {
        navigator.share({ title: 'Transcrição Fonética', text: sequenciaDigitada.join('') }).catch(() => {});
    } else {
        alert('A partilha nativa não é suportada. Use o botão copiar.');
    }
});

btnTranscribe.addEventListener('click', async () => {
    if (!sequenciaDigitada.length || tocandoAudioGlobal) return;

    vibrarTecla();
    requestWakeLock();
    tocandoAudioGlobal = true;

    btnTranscribe.disabled = true;
    btnTranscribe.innerText = 'Reproduzindo...';
    btnStopAudio.style.display = 'block';
    removerEfeitosKaraoke();

    if (currentAudio) {
        currentAudio.pause();
        currentAudio.currentTime = 0;
    }

    let stringIndex = 0;
    for (let index = 0; index < sequenciaDigitada.length && tocandoAudioGlobal; index += 1) {
        const char = sequenciaDigitada[index];
        if (char === ' ') {
            await new Promise((resolve) => setTimeout(resolve, Math.max(180, 260 / getPlaybackRate())));
            stringIndex += 1;
            continue;
        }

        await reproduzirFonema(char, stringIndex);
        if (!tocandoAudioGlobal) break;

        await new Promise((resolve) => setTimeout(resolve, Math.max(70, 120 / getPlaybackRate())));
        stringIndex += char.length;
    }

    resetarBotoesAudio();
});

document.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;

    let key = event.key;
    if (key === "'") key = 'ˈ';

    if (key === 'Backspace' || key === 'Delete') {
        event.preventDefault();
        document.getElementById('btn-delete').click();
        return;
    }

    if (key === ' ') {
        event.preventDefault();
        document.getElementById('btn-space').click();
        return;
    }

    const botaoAtivar = mapBotoesTeclado[key] || mapBotoesTeclado[key.toLowerCase()];
    if (botaoAtivar) {
        event.preventDefault();
        botaoAtivar.click();
    }
});

aplicarTema();

const iosPrompt = document.getElementById('ios-install-prompt');
const closeIosPrompt = document.getElementById('close-ios-prompt');

const isIos = () => {
    const userAgent = window.navigator.userAgent.toLowerCase();
    return /iphone|ipad|ipod/.test(userAgent);
};

const isInStandaloneMode = () => ('standalone' in window.navigator) && (window.navigator.standalone);

if (isIos() && !isInStandaloneMode()) {
    if (!sessionStorage.getItem('ios_prompt_fechado')) {
        setTimeout(() => {
            if (iosPrompt) iosPrompt.style.display = 'block';
        }, 2000);
    }
}

if (closeIosPrompt) {
    closeIosPrompt.addEventListener('click', () => {
        iosPrompt.style.display = 'none';
        // Guarda na sessão para não mostrar novamente até ele recarregar a aba
        sessionStorage.setItem('ios_prompt_fechado', 'true');
    });
}