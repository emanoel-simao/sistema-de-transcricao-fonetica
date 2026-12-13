// === REGISTO DO SERVICE WORKER ===
if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('./sw.js')
            .then((reg) => console.log('Service Worker registado com sucesso!', reg))
            .catch((err) => console.log('Erro ao registar o Service Worker:', err));
    });
}

// === CONFIGURAÇÃO INICIAL ===
const defaultConfig = { haptic: true, voice: 'mat', playbackRate: '1.0' };
let configUsuario = { ...defaultConfig, ...JSON.parse(localStorage.getItem('lefran_config') || '{}'), voice: 'mat' };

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
const btnPlayWord = document.getElementById('btn-play-word');
const btnTranscribe = document.getElementById('btn-transcribe');
const btnStopAudio = document.getElementById('btn-stop-audio');
const infoCard = document.getElementById('info-fonema-card');
const videoCard = document.getElementById('video-fonema-card');
const videoWrapper = document.getElementById('video-wrapper');
const videoPlayer = document.getElementById('phoneme-video');
const videoBadge = document.getElementById('video-fonema-badge');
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
let activeAudioContext = null;
let rawBufferCache = {};
let trimmedBufferCache = {};
let activeWordSource = null;
let wordKaraokeTimeouts = [];
let currentPlaybackToken = 0;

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
    if (activeWordSource) {
        activeWordSource.playbackRate.value = velocidade;
    }
    if (videoPlayer) {
        videoPlayer.playbackRate = velocidade;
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
    if (btnPlayWord) {
        btnPlayWord.innerText = '🗣️ Ouvir Palavra';
        btnPlayWord.disabled = false;
    }
    btnStopAudio.style.display = 'none';
    removerEfeitosKaraoke();
    tocandoAudioGlobal = false;
}

function persistirEstado() {
    configUsuario.haptic = !!toggleHaptic?.checked;
    configUsuario.voice = 'mat';
    if (selectVoice) {
        selectVoice.value = 'mat';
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
    selectVoice.value = 'mat';
    selectVoice.addEventListener('change', () => {
        configUsuario.voice = 'mat';
        selectVoice.value = 'mat';
        persistConfig();
    });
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
    p: { mat: ['P Mat 1.m4a', 'P Mat 2.m4a'] },
    t: { mat: ['T Math 1.m4a', 'T Mat 2.m4a'] },
    k: { mat: ['K Mat 1.m4a', 'K Mat 2.m4a'] },
    b: { mat: ['B Mat 1.m4a', 'B Mat 2.m4a'] },
    d: { mat: ['D Mat 1.m4a', 'D Mat 2.m4a'] },
    g: { mat: ['G Mat 1.m4a', 'G Mat 2.m4a'] },
    m: { mat: ['M Mat 1.m4a', 'M Mat 2.m4a'] },
    n: { mat: ['N Mat 1.m4a', 'N Mat 2.m4a'] },
    'ɲ': { mat: ['ɲ Mat 1.m4a', 'ɲ Mat 2.m4a'] },
    f: { mat: ['F Mat 1.m4a', 'F Mat 2.m4a'] },
    v: { mat: ['V Mat 1.m4a', 'V Mat 2.m4a'] },
    s: { mat: ['S Mat 1.m4a', 'S Mat 2.m4a'] },
    z: { mat: ['Z Mat 1.m4a', 'Z Mat 2.m4a'] },
    'ʃ': { mat: ['ʃ Mat 1.m4a', 'ʃ Mat 2.m4a'] },
    'ʒ': { mat: ['ʒ  Mat 1.m4a', 'ʒ Mat 2.m4a'] },
    l: { mat: ['L Mat 1.m4a', 'L Mat 2.m4a'] },
    'ʎ': { mat: ['ʎ Mat 1.m4a', 'ʎ Mat 1(1).m4a'] },
    r: { mat: ['r Mat 1(1).m4a', 'r Mat 2(1).m4a'] },
    R: { mat: ['R Mat 1.m4a', 'R Mat 2.m4a'] },
    'ɻ': { mat: ['ɻ Mat 1.m4a', 'ɻ  Mat 1.m4a'] },
    x: { mat: ['X Mat 1.m4a', 'X Mat 2.m4a'] },
    'tʃ': { mat: ['tʃ Mat 1.m4a', 'tʃ Mat 2.m4a'] },
    'dʒ': { mat: ['dʒ Mat 1.m4a'] },
    j: { mat: ['J Mat 1.m4a', 'Y Mat 1.m4a', 'Y Mat 2.m4a'] },
    w: { mat: ['W Mat 1.m4a'] },
    a: { mat: ['a Mat 1.m4a', 'a Mat 2.m4a'] },
    e: { mat: ['e Mat 1.m4a', 'e Mat 2.m4a'] },
    'ɛ': { mat: ['ɛ Mat 1.m4a', 'ɛ mat 2.m4a'] },
    i: { mat: ['I Mat 1.m4a', 'I Mat 2.m4a'] },
    o: { mat: ['O Mat 1.m4a', 'O Mat 2.m4a'] },
    'ɔ': { mat: ['ɔ Mat 1.m4a', 'ɔ Mat 2.m4a'] },
    u: { mat: ['U Mat 1.m4a'] },
    'ĩ': { mat: ['ĩ Mat 1.m4a', 'ĩ Mat 2!.m4a'] },
    'ẽ': { mat: ['ẽ Mat 1.m4a', 'ẽ Mat 2.m4a'] },
    'ã': { mat: ['ã Mat 1.m4a', 'ã Mat 2.m4a', 'ã Mat 1(1).m4a', 'ã Mat 2(1).m4a'] },
    'õ': { mat: ['Õ Mat 1.m4a', 'Õ Mat 2.m4a'] },
    'ũ': { mat: ['Û Mat 1.m4a', 'Û mat 2.m4a'] }
};

function normalizeVoice() {
    return 'mat';
}

function getAudioFileForChar(char) {
    const entry = localAudioMap[char];
    if (!entry) return null;
    if (entry.mat?.length) return entry.mat[0];
    return null;
}

// === MAPA E CONTROLE DE VÍDEOS SILENCIOSOS ===
const BASE_VIDEO_PATH = './video/';
const VIDEO_PREPARE_TIMEOUT_MS = 700;
const localVideoMap = {
    p: 'P.mp4',
    t: 'T.mp4',
    k: 'K.mp4',
    b: 'B.mp4',
    d: 'D.mp4',
    g: 'G.mp4',
    m: 'M.mp4',
    n: 'N.mp4',
    'ɲ': 'ɲ.mp4',
    f: 'F.mp4',
    v: 'V.mp4',
    s: 'S.mp4',
    z: 'Z.mp4',
    'ʃ': 'ʃ.mp4',
    'ʒ': 'ʒ.mp4',
    l: 'L.mp4',
    'ʎ': 'ʎ.mp4',
    r: 'r(1).mp4',
    R: 'R.mp4',
    'ɻ': 'ɻ.mp4',
    x: 'X.mp4',
    'tʃ': 'tʃ.mp4',
    'dʒ': 'dʒ.mp4',
    j: 'j.mp4',
    w: 'W.mp4',
    a: 'A.mp4',
    e: 'e.mp4',
    'ɛ': 'ɛ.mp4',
    i: 'I.mp4',
    o: 'o.mp4',
    'ɔ': 'ɔ.mp4',
    u: 'U.mp4',
    'ĩ': 'ĩ.mp4',
    'ẽ': 'ẽ.mp4',
    'ã': 'ã.mp4',
    'õ': 'õ.mp4',
    'ũ': 'ũ.mp4'
};

// Deslocamento inicial (em segundos) para pular a pausa inicial de cada vídeo e sincronizar a boca com o áudio
const localVideoStartOffset = {
    p: 1.12,
    t: 1.87,
    k: 1.22,
    b: 0.68,
    d: 1.72,
    g: 0.80,
    m: 1.00,
    n: 0.70,
    'ɲ': 0.75,
    f: 0.80,
    v: 0.18,
    s: 0.78,
    z: 0.68,
    'ʃ': 0.68,
    'ʒ': 0.95,
    l: 0.45,
    'ʎ': 0.22,
    r: 0.22,
    R: 0.25,
    'ɻ': 0.60,
    x: 0.38,
    'tʃ': 0.95,
    'dʒ': 0.38,
    j: 0.92,
    w: 0.32,
    a: 1.10,
    e: 1.00,
    'ɛ': 0.62,
    i: 1.25,
    o: 0.68,
    'ɔ': 1.02,
    u: 0.58,
    'ĩ': 0.95,
    'ẽ': 1.22,
    'ã': 1.12,
    'õ': 0.82,
    'ũ': 0.42
};

function enforceMutedVideo(videoEl) {
    if (!videoEl) return;
    videoEl.defaultMuted = true;
    videoEl.muted = true;
    videoEl.volume = 0;
}

if (videoPlayer) {
    enforceMutedVideo(videoPlayer);
    videoPlayer.addEventListener('volumechange', () => {
        if (!videoPlayer.muted || videoPlayer.volume > 0) {
            enforceMutedVideo(videoPlayer);
        }
    });
}

function getVideoStartOffset(char) {
    const offset = localVideoStartOffset[char];
    return Number.isFinite(offset) && offset > 0 ? offset : 0;
}

function waitForEventOrTimeout(target, eventName, timeoutMs, isAlreadyReady) {
    if (isAlreadyReady && isAlreadyReady()) {
        return Promise.resolve();
    }
    return new Promise((resolve) => {
        let done = false;
        const finish = () => {
            if (done) return;
            done = true;
            target.removeEventListener(eventName, onEvent);
            target.removeEventListener('error', onEvent);
            clearTimeout(timer);
            resolve();
        };
        const onEvent = () => finish();
        const timer = window.setTimeout(finish, timeoutMs);
        target.addEventListener(eventName, onEvent, { once: true });
        target.addEventListener('error', onEvent, { once: true });
    });
}

async function prepararVideoFonema(char, token) {
    if (!videoCard || !videoPlayer) return false;
    const videoFile = localVideoMap[char];
    if (!videoFile) return false;

    videoCard.style.display = 'block';
    if (videoBadge) {
        videoBadge.innerText = `[ ${char} ]`;
    }

    const videoUrl = new URL(BASE_VIDEO_PATH + encodeURIComponent(videoFile), window.location.href).toString();
    const targetOffset = getVideoStartOffset(char);

    enforceMutedVideo(videoPlayer);
    videoPlayer.pause();
    videoPlayer.playbackRate = getPlaybackRate();

    if (videoPlayer.dataset.currentSrc !== videoUrl) {
        videoPlayer.src = videoUrl;
        videoPlayer.dataset.currentSrc = videoUrl;
        videoPlayer.dataset.currentChar = char;
        videoPlayer.load();
    } else {
        videoPlayer.dataset.currentChar = char;
    }

    await waitForEventOrTimeout(
        videoPlayer,
        'loadedmetadata',
        VIDEO_PREPARE_TIMEOUT_MS,
        () => videoPlayer.readyState >= 1
    );
    if (token !== undefined && token !== currentPlaybackToken) return false;

    const dur = Number.isFinite(videoPlayer.duration) && videoPlayer.duration > 0 ? videoPlayer.duration : null;
    const safeOffset = dur ? Math.min(targetOffset, Math.max(0, dur - 0.15)) : targetOffset;

    if (Math.abs((videoPlayer.currentTime || 0) - safeOffset) > 0.03) {
        const seekPromise = waitForEventOrTimeout(videoPlayer, 'seeked', 450);
        try {
            videoPlayer.currentTime = safeOffset;
        } catch (e) { }
        await seekPromise;
    }
    if (token !== undefined && token !== currentPlaybackToken) return false;

    await waitForEventOrTimeout(
        videoPlayer,
        'canplay',
        300,
        () => videoPlayer.readyState >= 2
    );
    return token === undefined || token === currentPlaybackToken;
}

if (videoWrapper && videoPlayer) {
    videoWrapper.addEventListener('click', async () => {
        const char = videoPlayer.dataset.currentChar;
        if (!videoPlayer.dataset.currentSrc || !char) return;
        const token = ++currentPlaybackToken;
        const ok = await prepararVideoFonema(char, token);
        if (ok) {
            enforceMutedVideo(videoPlayer);
            videoPlayer.playbackRate = getPlaybackRate();
            videoPlayer.play().catch(() => { });
        }
    });
}

async function reproduzirVideoFonema(char) {
    const ok = await prepararVideoFonema(char);
    if (ok && videoPlayer) {
        enforceMutedVideo(videoPlayer);
        videoPlayer.playbackRate = getPlaybackRate();
        videoPlayer.play().catch(() => { });
    }
}

function pararVideoFonema(ocultar = false) {
    if (!videoPlayer) return;
    videoPlayer.pause();
    if (ocultar) {
        videoPlayer.currentTime = 0;
        if (videoCard) {
            videoCard.style.display = 'none';
        }
        if (videoBadge) {
            videoBadge.innerText = '[ - ]';
        }
    }
}

function agendarVideosSequenciaPalavra(caracteres) {
    wordKaraokeTimeouts.forEach(clearTimeout);
    wordKaraokeTimeouts = [];

    const fonemasComVideo = caracteres.filter((ch) => Boolean(localVideoMap[ch]));
    if (!fonemasComVideo.length) return;

    reproduzirVideoFonema(fonemasComVideo[0]);
    const intervaloMs = Math.max(240, 420 / getPlaybackRate());
    for (let i = 1; i < fonemasComVideo.length; i += 1) {
        const ch = fonemasComVideo[i];
        const tId = window.setTimeout(() => {
            if (!tocandoAudioGlobal) return;
            reproduzirVideoFonema(ch);
        }, i * intervaloMs);
        wordKaraokeTimeouts.push(tId);
    }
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
    j: { arquivo: 'j.mp3' },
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
        { char: 'dʒ', bg: '#e2f0cb', text: '#2a3b5c' }, { char: 'j', bg: '#dcedc1', text: '#2a3b5c' }, { char: 'w', bg: '#ffdac1', text: '#2a3b5c' }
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
    j: { saida: 'Oral', modo: 'Aproximante (Semivogal)', ponto: 'Palatal', voz: 'Sonoro' },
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
    const voice = 'mat';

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

    wordKaraokeTimeouts.forEach(clearTimeout);
    wordKaraokeTimeouts = [];
    if (activeWordSource) {
        try {
            activeWordSource.stop();
            activeWordSource.disconnect();
        } catch (e) { }
        activeWordSource = null;
    }

    if (currentAudio) {
        currentAudio.pause();
        currentAudio.currentTime = 0;
        if (currentAudioEndResolver) {
            currentAudioEndResolver();
            currentAudioEndResolver = null;
        }
    }

    const token = ++currentPlaybackToken;
    const audioUrl = new URL(BASE_AUDIO_PATH + encodeURIComponent(fileName), window.location.href).toString();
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
        const audioReadyPromise = waitForEventOrTimeout(
            currentAudio,
            'canplay',
            500,
            () => currentAudio.readyState >= 2
        );
        const [, videoReady] = await Promise.all([
            audioReadyPromise,
            prepararVideoFonema(char, token)
        ]);
        if (token !== currentPlaybackToken) {
            if (currentAudioEndResolver) {
                currentAudioEndResolver();
                currentAudioEndResolver = null;
            }
            return;
        }

        const rate = getPlaybackRate();
        currentAudio.playbackRate = rate;
        if (videoReady && videoPlayer) {
            enforceMutedVideo(videoPlayer);
            videoPlayer.playbackRate = rate;
            videoPlayer.play().catch(() => { });
        }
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
    pararVideoFonema(true);
    requestWakeLock();
});

btnStopAudio.addEventListener('click', () => {
    vibrarTecla();
    currentPlaybackToken += 1;
    tocandoAudioGlobal = false;
    if ('speechSynthesis' in window) {
        window.speechSynthesis.cancel();
    }
    wordKaraokeTimeouts.forEach(clearTimeout);
    wordKaraokeTimeouts = [];
    if (activeWordSource) {
        try {
            activeWordSource.stop();
            activeWordSource.disconnect();
        } catch (e) { }
        activeWordSource = null;
    }
    if (currentAudio) {
        currentAudio.pause();
        currentAudio.currentTime = 0;
    }
    if (currentAudioEndResolver) {
        currentAudioEndResolver();
        currentAudioEndResolver = null;
    }
    pararVideoFonema(false);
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
        navigator.share({ title: 'Transcrição Fonética', text: sequenciaDigitada.join('') }).catch(() => { });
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
    if (btnPlayWord) btnPlayWord.disabled = true;
    btnTranscribe.innerText = 'Reproduzindo...';
    btnStopAudio.style.display = 'block';
    removerEfeitosKaraoke();

    wordKaraokeTimeouts.forEach(clearTimeout);
    wordKaraokeTimeouts = [];
    if ('speechSynthesis' in window) {
        window.speechSynthesis.cancel();
    }
    if (activeWordSource) {
        try {
            activeWordSource.stop();
            activeWordSource.disconnect();
        } catch (e) { }
        activeWordSource = null;
    }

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

// === MOTOR DE REPRODUÇÃO DE PALAVRA CORRIDA (WEB AUDIO API) ===
// Dicionário extensível para futuras palavras gravadas inteiras pela voz masculina
const bancoPalavrasGravadas = {
    // Exemplo: 'patu': { mat: 'audio/palavras/pato_mat.m4a' }
};

function getAudioContext() {
    if (!activeAudioContext) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) {
            activeAudioContext = new AudioCtx();
        }
    }
    if (activeAudioContext && activeAudioContext.state === 'suspended') {
        activeAudioContext.resume().catch(() => { });
    }
    return activeAudioContext;
}

async function fetchAudioBuffer(url, ctx) {
    if (rawBufferCache[url]) {
        return rawBufferCache[url];
    }
    const response = await fetch(url);
    if (!response.ok) {
        throw new Error(`Falha ao descarregar áudio: ${url}`);
    }
    const arrayBuf = await response.arrayBuffer();
    const decoded = await ctx.decodeAudioData(arrayBuf);
    rawBufferCache[url] = decoded;
    return decoded;
}

// Pré-carrega as vozes do sistema
if ('speechSynthesis' in window) {
    window.speechSynthesis.getVoices();
    if (window.speechSynthesis.onvoiceschanged !== undefined) {
        window.speechSynthesis.onvoiceschanged = () => {
            window.speechSynthesis.getVoices();
        };
    }
}

// Seleciona a melhor voz instalada no dispositivo de acordo com o gênero (feminino ou masculino)
function obterMelhorVozTTS(ehMasculino) {
    if (!('speechSynthesis' in window)) return null;
    const vozes = window.speechSynthesis.getVoices();
    if (!vozes || !vozes.length) return null;

    const vozesPt = vozes.filter((v) => {
        const l = (v.lang || '').toLowerCase().replace('_', '-');
        return l.includes('pt-br') || l.includes('pt');
    });
    const candidatas = vozesPt.length ? vozesPt : vozes;

    const termosMasc = ['male', 'homem', 'masculin', 'daniel', 'antonio', 'felipe', 'thiago', 'fabio', 'jfs', 'pt-br-x-jfs'];
    const termosFem = ['female', 'mulher', 'feminin', 'maria', 'luciana', 'francisca', 'yara', 'heloisa', 'vitoria', 'leticia', 'brenda', 'afs', 'pt-br-x-afs'];

    const desejados = ehMasculino ? termosMasc : termosFem;
    const indesejados = ehMasculino ? termosFem : termosMasc;

    let melhor = candidatas.find((v) => {
        const n = (v.name || '').toLowerCase();
        return desejados.some((k) => n.includes(k));
    });

    if (!melhor && ehMasculino) {
        melhor = candidatas.find((v) => {
            const n = (v.name || '').toLowerCase();
            return !indesejados.some((k) => n.includes(k));
        });
    }

    return melhor || candidatas[0] || null;
}

// Converte símbolos fonéticos para texto em português para leitura fluida da palavra
function converterFonemasParaTexto(arr) {
    if (!arr || !arr.length) return '';
    return arr.join('')
        .replace(/[\[\]\/ˈˌ]/g, '')
        .replace(/j/g, 'i')
        .replace(/ʃ/g, 'ch')
        .replace(/ʒ/g, 'j')
        .replace(/ʎ/g, 'lh')
        .replace(/ɲ/g, 'nh')
        .replace(/tʃ/g, 'tch')
        .replace(/dʒ/g, 'dj')
        .replace(/ã/g, 'an')
        .replace(/ẽ/g, 'en')
        .replace(/ĩ/g, 'in')
        .replace(/õ/g, 'on')
        .replace(/ũ/g, 'un')
        .replace(/ɛ/g, 'é')
        .replace(/ɔ/g, 'ó')
        .replace(/w/g, 'u')
        .replace(/ɻ/g, 'r')
        .replace(/R/g, 'rr')
        .trim();
}

async function getAudioBuffer(url, ctx) {
    if (rawBufferCache[url]) {
        return rawBufferCache[url];
    }
    return await fetchAudioBuffer(url, ctx);
}

// Concatena todos os fonemas sem cortar nem descartar nenhuma letra (garante que todas toquem)
function concatenarFonemasEmPalavra(itens, ctx) {
    const sampleRate = ctx.sampleRate;
    const spacePauseSamples = Math.floor(0.18 * sampleRate);

    let totalLength = 0;
    const cues = [];

    for (let i = 0; i < itens.length; i++) {
        const item = itens[i];
        if (item.isSpace) {
            totalLength += spacePauseSamples;
            continue;
        }
        const buf = item.buffer;
        if (!buf) continue;
        const startSample = totalLength;
        cues.push({
            char: item.char,
            indexNoVisor: item.indexNoVisor,
            startSample: startSample,
            durationSamples: buf.length,
            buf: buf
        });
        totalLength = startSample + buf.length;
    }

    if (totalLength <= 0) return null;

    const masterBuffer = ctx.createBuffer(2, totalLength, sampleRate);
    const masterLeft = masterBuffer.getChannelData(0);
    const masterRight = masterBuffer.getChannelData(1);

    for (let i = 0; i < cues.length; i++) {
        const cue = cues[i];
        const buf = cue.buf;
        const left = buf.getChannelData(0);
        const right = buf.numberOfChannels > 1 ? buf.getChannelData(1) : left;

        for (let s = 0; s < buf.length; s++) {
            const destIdx = cue.startSample + s;
            if (destIdx < totalLength) {
                masterLeft[destIdx] += left[s];
                masterRight[destIdx] += right[s];
            }
        }
    }

    // Normalização para evitar clipping/distorção
    let peak = 0;
    for (let i = 0; i < totalLength; i++) {
        const valL = Math.abs(masterLeft[i]);
        const valR = Math.abs(masterRight[i]);
        if (valL > peak) peak = valL;
        if (valR > peak) peak = valR;
    }
    if (peak > 0.95) {
        const gain = 0.95 / peak;
        for (let i = 0; i < totalLength; i++) {
            masterLeft[i] *= gain;
            masterRight[i] *= gain;
        }
    }

    return { masterBuffer, cues };
}

if (btnPlayWord) {
    btnPlayWord.addEventListener('click', async () => {
        if (!sequenciaDigitada.length || tocandoAudioGlobal) return;

        vibrarTecla();
        requestWakeLock();
        tocandoAudioGlobal = true;

        btnPlayWord.disabled = true;
        btnTranscribe.disabled = true;
        btnPlayWord.innerText = 'Falando...';
        btnStopAudio.style.display = 'block';
        removerEfeitosKaraoke();

        wordKaraokeTimeouts.forEach(clearTimeout);
        wordKaraokeTimeouts = [];

        if (currentAudio) {
            currentAudio.pause();
            currentAudio.currentTime = 0;
        }
        if (activeWordSource) {
            try {
                activeWordSource.stop();
                activeWordSource.disconnect();
            } catch (e) { }
            activeWordSource = null;
        }

        const voice = 'mat';
        const textoLimpo = converterFonemasParaTexto(sequenciaDigitada).toLowerCase();

        // 1. Prioridade: Se existir a palavra gravada completa em estúdio
        const palavraGravada = bancoPalavrasGravadas[textoLimpo];
        if (palavraGravada) {
            const arquivoPalavra = palavraGravada.mat || palavraGravada[voice];
            if (arquivoPalavra) {
                const audioUrl = new URL(arquivoPalavra, window.location.href).toString();
                currentAudio = new Audio(audioUrl);
                currentAudio.playbackRate = getPlaybackRate();
                agendarVideosSequenciaPalavra(sequenciaDigitada);
                await currentAudio.play();
                await new Promise((resolve) => {
                    currentAudio.onended = resolve;
                    currentAudio.onerror = resolve;
                });
                wordKaraokeTimeouts.forEach(clearTimeout);
                wordKaraokeTimeouts = [];
                resetarBotoesAudio();
                return;
            }
        }

        // 2. Fala Contínua da Palavra (Síntese de Voz Nativa em Português Brasileiro - Voz Masculina)
        if ('speechSynthesis' in window && textoLimpo) {
            window.speechSynthesis.cancel();
            const utterance = new SpeechSynthesisUtterance(textoLimpo);
            utterance.lang = 'pt-BR';
            utterance.rate = Math.min(1.4, Math.max(0.7, getPlaybackRate()));

            const ehMasculino = true;
            // Ajusta o tom (pitch) mais grave para voz masculina
            utterance.pitch = 0.8;

            const vozEscolhida = obterMelhorVozTTS(ehMasculino);
            if (vozEscolhida) {
                utterance.voice = vozEscolhida;
            }

            utterance.onend = () => {
                wordKaraokeTimeouts.forEach(clearTimeout);
                wordKaraokeTimeouts = [];
                resetarBotoesAudio();
            };
            utterance.onerror = () => {
                wordKaraokeTimeouts.forEach(clearTimeout);
                wordKaraokeTimeouts = [];
                resetarBotoesAudio();
            };

            agendarVideosSequenciaPalavra(sequenciaDigitada);
            window.speechSynthesis.speak(utterance);
            return;
        }

        // 3. Fallback: Concatenação segura de todos os fonemas sem cortes
        const ctx = getAudioContext();
        if (!ctx) {
            resetarBotoesAudio();
            return;
        }

        try {
            const itensParaMontar = [];
            let stringPos = 0;

            for (let i = 0; i < sequenciaDigitada.length; i++) {
                const char = sequenciaDigitada[i];
                if (char === ' ') {
                    itensParaMontar.push({ isSpace: true });
                    stringPos += 1;
                    continue;
                }
                const fileName = getAudioFileForChar(char, voice);
                if (fileName) {
                    const url = new URL(BASE_AUDIO_PATH + encodeURIComponent(fileName), window.location.href).toString();
                    itensParaMontar.push({ char, url, indexNoVisor: stringPos });
                }
                stringPos += char.length;
            }

            const fonemasValidos = itensParaMontar.filter((it) => !it.isSpace);
            if (!fonemasValidos.length) {
                resetarBotoesAudio();
                return;
            }

            for (const item of fonemasValidos) {
                if (!tocandoAudioGlobal) {
                    resetarBotoesAudio();
                    return;
                }
                item.buffer = await getAudioBuffer(item.url, ctx);
            }

            if (!tocandoAudioGlobal) {
                resetarBotoesAudio();
                return;
            }

            const resultado = concatenarFonemasEmPalavra(itensParaMontar, ctx);
            if (!resultado || !resultado.masterBuffer) {
                resetarBotoesAudio();
                return;
            }

            const { masterBuffer, cues } = resultado;
            const rate = getPlaybackRate();

            activeWordSource = ctx.createBufferSource();
            activeWordSource.buffer = masterBuffer;
            activeWordSource.playbackRate.value = rate;
            activeWordSource.connect(ctx.destination);

            activeWordSource.onended = () => {
                wordKaraokeTimeouts.forEach(clearTimeout);
                wordKaraokeTimeouts = [];
                resetarBotoesAudio();
                activeWordSource = null;
            };

            const sampleRate = ctx.sampleRate;
            cues.forEach((cue) => {
                const delayMs = (cue.startSample / sampleRate / rate) * 1000;
                const tId = window.setTimeout(() => {
                    if (!tocandoAudioGlobal) return;
                    removerEfeitosKaraoke();
                    if (mapBotoesTeclado[cue.char]) {
                        mapBotoesTeclado[cue.char].classList.add('playing-karaoke');
                    }
                    reproduzirVideoFonema(cue.char);
                    setVisorSelectionIfFocused(cue.indexNoVisor, cue.char.length);
                }, delayMs);
                wordKaraokeTimeouts.push(tId);
            });

            activeWordSource.start(0);
        } catch (err) {
            console.error('Erro ao reproduzir palavra:', err);
            resetarBotoesAudio();
        }
    });
}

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