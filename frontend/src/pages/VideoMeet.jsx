import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { io } from 'socket.io-client';
import VideocamIcon from '@mui/icons-material/Videocam';
import VideocamOffIcon from '@mui/icons-material/VideocamOff';
import MicIcon from '@mui/icons-material/Mic';
import MicOffIcon from '@mui/icons-material/MicOff';
import ScreenShareIcon from '@mui/icons-material/ScreenShare';
import StopScreenShareIcon from '@mui/icons-material/StopScreenShare';
import ChatIcon from '@mui/icons-material/Chat';
import CallEndIcon from '@mui/icons-material/CallEnd';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import SendIcon from '@mui/icons-material/Send';
import styles from '../styles/videoComponent.module.css';

// true  = MY OWN tile is mirrored like a real mirror (my right hand appears on the right).
// false = my own tile shows the raw camera image (my right hand appears on the left).
const MIRROR_SELF_VIEW = true;

// Other people are shown exactly as they really look to you (not flipped).
// Only set this to true if you test alone with several tabs and want every tab mirrored.
const MIRROR_OTHERS = false;

// Your backend runs on port 3000 (PORT is not set in .env, so app.js falls back to 3000)
const SERVER_URL = 'http://localhost:3000';

// STUN finds your public address. For users on different networks add a TURN server here too.
const ICE_CONFIG = {
    iceServers: [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' },
    ],
};

/* "Soham Ghodke" -> "SG", "Soham" -> "S" */
const getInitials = (name = '') => {
    const parts = name.trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return '?';
    if (parts.length === 1) return parts[0][0].toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
};

/* Picks the arrangement (columns x rows, 16:9 or 3:4) that gives the biggest tiles.
   All tiles get exactly the same size, and the last row is centered by CSS. */
function bestTileSize(n, W, H, gap) {
    if (!W || !H || n < 1) return { w: 320, h: 180 };
    const MAX_W = 1100;
    let best = { w: 0, h: 0, area: 0 };

    // wide screens: always 16:9. Tall screens (phones): also allow portrait 3:4 tiles.
    const ratios = W >= H ? [16 / 9] : [16 / 9, 3 / 4];

    for (const ratio of ratios) {
        for (let cols = 1; cols <= n; cols++) {
            const rows = Math.ceil(n / cols);
            let w = (W - gap * (cols - 1)) / cols;
            let h = w / ratio;
            const maxH = (H - gap * (rows - 1)) / rows;
            if (h > maxH) { h = maxH; w = h * ratio; }
            if (w > MAX_W) { w = MAX_W; h = w / ratio; }
            if (w * h > best.area) best = { w, h, area: w * h };
        }
    }
    return { w: Math.floor(best.w), h: Math.floor(best.h) };
}

/* Ask for camera + mic. If one of them fails, still try the other one. */
// 640x360 is plenty for a tile in a group call and is much lighter than HD
const VIDEO_CONSTRAINTS = { width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { ideal: 24 } };
const AUDIO_CONSTRAINTS = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };

/* The more people in the call, the less video each of us sends to each person.
   (In this kind of call you upload your video once PER person, so it adds up fast.) */
function qualityFor(n) {
    if (n <= 2) return { maxBitrate: 1_200_000, scale: 1, fps: 30 };
    if (n <= 4) return { maxBitrate: 700_000, scale: 1, fps: 24 };
    if (n <= 6) return { maxBitrate: 400_000, scale: 1.5, fps: 20 };
    if (n <= 9) return { maxBitrate: 250_000, scale: 2, fps: 15 };
    return { maxBitrate: 150_000, scale: 3, fps: 12 };
}

async function acquireMedia() {
    const gum = (c) => navigator.mediaDevices.getUserMedia(c);

    try {
        return { stream: await gum({ video: VIDEO_CONSTRAINTS, audio: AUDIO_CONSTRAINTS }), error: '' };
    } catch (err) {
        console.log('Media error:', err);
    }

    const tracks = [];
    const problems = [];
    try { tracks.push(...(await gum({ audio: AUDIO_CONSTRAINTS })).getTracks()); } catch { problems.push('microphone'); }
    try { tracks.push(...(await gum({ video: VIDEO_CONSTRAINTS })).getTracks()); } catch { problems.push('camera'); }

    return {
        stream: tracks.length ? new MediaStream(tracks) : null,
        error: problems.length
            ? `Could not access your ${problems.join(' and ')}. It may be blocked, or in use by another app or browser. You can still join and see/hear others.`
            : '',
    };
}

/* A <video> that follows a MediaStream */
function StreamVideo({ stream, muted = false, className = '', mirror = false }) {
    const ref = useRef(null);

    useEffect(() => {
        if (ref.current) ref.current.srcObject = stream || null;
    }, [stream]);

    // Other people's video is NEVER flipped; only my own preview is mirrored (like a real mirror).
    // Set with "important" so no leftover CSS rule can flip somebody else's video.
    useEffect(() => {
        ref.current?.style.setProperty('transform', mirror ? 'scaleX(-1)' : 'none', 'important');
    }, [mirror]);

    return <video ref={ref} className={className} autoPlay playsInline muted={muted} />;
}

/* One participant (me or somebody else) */
function Tile({ name, stream, local, micOn, camOn, sharing, mirror, style }) {
    const showVideo = !!stream && (sharing || camOn);
    return (
        <div className={`${styles.videoTile} ${sharing ? styles.presenting : ''}`} style={style}>
            {/* the <video> stays mounted (just hidden) so remote audio keeps playing */}
            <StreamVideo
                stream={stream}
                muted={local}
                className={showVideo ? '' : styles.videoHidden}
                mirror={mirror}
            />

            {!showVideo && (
                <div className={styles.avatarWrap}>
                    <div className={styles.avatar}>{getInitials(name)}</div>
                </div>
            )}

            {sharing && (
                <span className={styles.presentBadge}>
                    <ScreenShareIcon fontSize="inherit" /> Presenting
                </span>
            )}

            <div className={styles.tileInfo}>
                <span className={styles.tileName}>{name}{local ? ' (You)' : ''}</span>
                <span className={`${styles.statusIcon} ${micOn ? styles.on : styles.off}`} title={micOn ? 'Mic on' : 'Mic off'}>
                    {micOn ? <MicIcon fontSize="inherit" /> : <MicOffIcon fontSize="inherit" />}
                </span>
                <span className={`${styles.statusIcon} ${camOn ? styles.on : styles.off}`} title={camOn ? 'Camera on' : 'Camera off'}>
                    {camOn ? <VideocamIcon fontSize="inherit" /> : <VideocamOffIcon fontSize="inherit" />}
                </span>
            </div>
        </div>
    );
}

export default function VideoMeet() {
    const { url } = useParams();
    const navigate = useNavigate();

    const streamRef = useRef(null);          // my camera + mic
    const fallbackStreamRef = useRef(null);  // empty stream, used when I have no camera/mic
    const screenTrackRef = useRef(null);
    const socketRef = useRef(null);
    const socketIdRef = useRef(null);
    const peersRef = useRef({});             // socketId -> RTCPeerConnection
    const pendingIceRef = useRef({});        // ICE candidates that arrived too early
    const showChatRef = useRef(false);
    const qualityBusyRef = useRef(false);
    const qualityAgainRef = useRef(false);
    const chatEndRef = useRef(null);
    // what I tell everybody else about myself
    const myInfoRef = useRef({ name: '', micOn: true, camOn: true, sharing: false });

    const [inLobby, setInLobby] = useState(true);
    const [mediaChecked, setMediaChecked] = useState(false);
    const [mediaError, setMediaError] = useState('');
    const [username, setUsername] = useState('');
    const [localStream, setLocalStream] = useState(null);
    const [screenStream, setScreenStream] = useState(null);
    const [micOn, setMicOn] = useState(true);
    const [camOn, setCamOn] = useState(true);
    const [sharing, setSharing] = useState(false);

    const [peerIds, setPeerIds] = useState([]);          // everybody else in the room
    const [peerInfo, setPeerInfo] = useState({});        // id -> { name, micOn, camOn, sharing }
    const [remoteStreams, setRemoteStreams] = useState({}); // id -> MediaStream

    const [showChat, setShowChat] = useState(false);
    const [messages, setMessages] = useState([]);
    const [newMessage, setNewMessage] = useState('');
    const [unread, setUnread] = useState(0);
    const [copied, setCopied] = useState(false);

    // size of the area available for the video grid
    const [gridEl, setGridEl] = useState(null);
    const [gridBox, setGridBox] = useState(null);

    useLayoutEffect(() => {
        if (!gridEl) return;
        const measure = () => {
            const cs = getComputedStyle(gridEl);
            const W = Math.round(gridEl.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight));
            const H = Math.round(gridEl.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom));
            const gap = parseFloat(cs.columnGap) || 12;
            setGridBox((p) => (p && p.W === W && p.H === H && p.gap === gap ? p : { W, H, gap }));
        };
        measure();
        const ro = new ResizeObserver(measure);
        ro.observe(gridEl);
        return () => ro.disconnect();
    }, [gridEl]);

    const hasAudio = !!localStream?.getAudioTracks().length;
    const hasVideo = !!localStream?.getVideoTracks().length;
    const canShare = !!navigator.mediaDevices?.getDisplayMedia;

    /* ---------- camera + mic ---------- */
    useEffect(() => {
        let cancelled = false;

        acquireMedia().then(({ stream, error }) => {
            if (cancelled) {
                stream?.getTracks().forEach((t) => t.stop());
                return;
            }
            streamRef.current = stream;
            setLocalStream(stream);

            const a = !!stream?.getAudioTracks().length;
            const v = !!stream?.getVideoTracks().length;
            setMicOn(a);
            setCamOn(v);
            myInfoRef.current = { ...myInfoRef.current, micOn: a, camOn: v };

            setMediaError(error);
            setMediaChecked(true);
        });

        return () => {
            cancelled = true;
            streamRef.current?.getTracks().forEach((t) => t.stop());
            streamRef.current = null;
        };
    }, []);

    // close everything when leaving the page
    useEffect(() => {
        return () => {
            socketRef.current?.disconnect();
            Object.values(peersRef.current).forEach((pc) => pc.close());
            peersRef.current = {};
        };
    }, []);

    // people joined / left, or I started / stopped presenting -> adjust quality
    useEffect(() => {
        applyQuality();
    }, [peerIds.length, sharing]);

    useEffect(() => {
        chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, [messages, showChat]);

    /* ---------- tell others about my mic / camera / sharing state ---------- */
    const sendInfo = (toId) => {
        socketRef.current?.emit('signal', toId, JSON.stringify({ info: myInfoRef.current }));
    };

    const broadcastInfo = () => {
        Object.keys(peersRef.current).forEach(sendInfo);
    };

    /* ---------- WebRTC helpers ---------- */
    const replaceVideoTrack = (track) => {
        Object.values(peersRef.current).forEach((pc) => {
            pc.getTransceivers()
                .filter((t) => t.receiver.track.kind === 'video')
                .forEach((t) => t.sender.replaceTrack(track));
        });
    };

    // Lower the video quality we SEND as the call gets bigger (keeps CPU and upload under control).
    // Runs one at a time: two overlapping runs would break each other's setParameters().
    const applyQuality = async () => {
        if (qualityBusyRef.current) {
            qualityAgainRef.current = true; // run once more when the current run is done
            return;
        }
        qualityBusyRef.current = true;
        try {
            do {
                qualityAgainRef.current = false;

                const n = Object.keys(peersRef.current).length + 1;
                const q = qualityFor(n);
                const presenting = !!screenTrackRef.current;

                for (const pc of Object.values(peersRef.current)) {
                    for (const t of pc.getTransceivers()) {
                        if (t.receiver.track.kind !== 'video' || !t.sender) continue;
                        try {
                            const params = t.sender.getParameters();
                            if (!params.encodings || !params.encodings.length) params.encodings = [{}];
                            const enc = params.encodings[0];
                            if (presenting) {
                                // a shared screen needs sharp text, but not many frames
                                enc.maxBitrate = 1_500_000;
                                enc.scaleResolutionDownBy = 1;
                                enc.maxFramerate = 15;
                            } else {
                                enc.maxBitrate = q.maxBitrate;
                                enc.scaleResolutionDownBy = q.scale;
                                enc.maxFramerate = q.fps;
                            }
                            await t.sender.setParameters(params);
                        } catch (err) {
                            console.log('Quality error:', err.message);
                        }
                    }
                }
            } while (qualityAgainRef.current);
        } finally {
            qualityBusyRef.current = false;
        }
    };

    const createPeer = (id) => {
        if (peersRef.current[id]) return peersRef.current[id];

        const pc = new RTCPeerConnection(ICE_CONFIG);

        pc.onicecandidate = (e) => {
            if (e.candidate) {
                socketRef.current.emit('signal', id, JSON.stringify({ ice: e.candidate }));
            }
        };

        pc.onconnectionstatechange = () => {
            if (pc.connectionState === 'connected') applyQuality();
        };

        pc.ontrack = (e) => {
            const stream = e.streams && e.streams[0];
            if (stream) {
                setRemoteStreams((prev) => (prev[id] === stream ? prev : { ...prev, [id]: stream }));
            }
        };

        // Always have one audio and one video "slot", even without a camera or mic,
        // so that screen sharing and the other person's video still work.
        if (!streamRef.current && !fallbackStreamRef.current) {
            fallbackStreamRef.current = new MediaStream();
        }
        const stream = streamRef.current || fallbackStreamRef.current;
        ['audio', 'video'].forEach((kind) => {
            const track = streamRef.current?.getTracks().find((t) => t.kind === kind);
            if (track) pc.addTrack(track, stream);
            else pc.addTransceiver(kind, { direction: 'sendrecv', streams: [stream] });
        });

        // if I am presenting right now, the new person should see my screen
        if (screenTrackRef.current) {
            pc.getTransceivers()
                .filter((t) => t.receiver.track.kind === 'video')
                .forEach((t) => t.sender.replaceTrack(screenTrackRef.current));
        }

        peersRef.current[id] = pc;
        return pc;
    };

    const handleUserJoined = (joinedId, clients) => {
        const others = clients.filter((c) => c !== socketIdRef.current);
        setPeerIds(others);

        others.forEach((clientId) => {
            createPeer(clientId);
            sendInfo(clientId); // introduce myself: name + mic/cam status
        });

        // I am the new user -> I send an offer to everybody already there
        if (joinedId === socketIdRef.current) {
            others.forEach(async (clientId) => {
                const pc = peersRef.current[clientId];
                try {
                    const offer = await pc.createOffer();
                    await pc.setLocalDescription(offer);
                    socketRef.current.emit(
                        'signal',
                        clientId,
                        JSON.stringify({ sdp: pc.localDescription })
                    );
                } catch (err) {
                    console.log('Offer error:', err);
                }
            });
        }
    };

    const handleSignal = async (fromId, message) => {
        const signal = JSON.parse(message);

        // somebody told us their name / mic / camera / sharing status
        if (signal.info) {
            setPeerInfo((prev) => ({ ...prev, [fromId]: signal.info }));
            return;
        }

        const pc = peersRef.current[fromId] || createPeer(fromId);

        try {
            if (signal.sdp) {
                await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));

                const queued = pendingIceRef.current[fromId] || [];
                for (const c of queued) await pc.addIceCandidate(c);
                pendingIceRef.current[fromId] = [];

                if (signal.sdp.type === 'offer') {
                    const answer = await pc.createAnswer();
                    await pc.setLocalDescription(answer);
                    socketRef.current.emit(
                        'signal',
                        fromId,
                        JSON.stringify({ sdp: pc.localDescription })
                    );
                }
            } else if (signal.ice) {
                if (pc.remoteDescription) {
                    await pc.addIceCandidate(new RTCIceCandidate(signal.ice));
                } else {
                    (pendingIceRef.current[fromId] ||= []).push(new RTCIceCandidate(signal.ice));
                }
            }
        } catch (err) {
            console.log('Signal error:', err);
        }
    };

    const handleUserLeft = (id) => {
        peersRef.current[id]?.close();
        delete peersRef.current[id];
        delete pendingIceRef.current[id];
        setPeerIds((prev) => prev.filter((p) => p !== id));
        setPeerInfo((prev) => { const { [id]: _x, ...rest } = prev; return rest; });
        setRemoteStreams((prev) => { const { [id]: _x, ...rest } = prev; return rest; });
    };

    const handleChat = (data, sender, senderId) => {
        const mine = senderId === socketIdRef.current;
        setMessages((m) => [...m, { sender, text: data, mine }]);
        if (!mine && !showChatRef.current) setUnread((u) => u + 1);
    };

    /* ---------- join the room ---------- */
    const joinMeeting = () => {
        if (!username.trim()) return;

        myInfoRef.current = { ...myInfoRef.current, name: username.trim() };

        const socket = io(SERVER_URL);
        socketRef.current = socket;

        socket.on('connect', () => {
            socketIdRef.current = socket.id;
            socket.emit('join-call', url);
        });
        socket.on('connect_error', (err) => console.log('Socket error:', err.message));
        socket.on('user-joined', handleUserJoined);
        socket.on('signal', handleSignal);
        socket.on('user-left', handleUserLeft);
        socket.on('chat-message', handleChat);

        setInLobby(false);
    };

    /* ---------- controls ---------- */
    const toggleMic = () => {
        const tracks = streamRef.current?.getAudioTracks() || [];
        if (!tracks.length) return;
        const next = !micOn;
        tracks.forEach((t) => (t.enabled = next));
        setMicOn(next);
        myInfoRef.current.micOn = next;
        broadcastInfo();
    };

    const toggleCam = () => {
        const tracks = streamRef.current?.getVideoTracks() || [];
        if (!tracks.length) return;
        const next = !camOn;
        tracks.forEach((t) => (t.enabled = next));
        setCamOn(next);
        myInfoRef.current.camOn = next;
        broadcastInfo();
    };

    const stopScreen = () => {
        if (!screenTrackRef.current) return;
        screenTrackRef.current.stop();
        screenTrackRef.current = null;
        replaceVideoTrack(streamRef.current?.getVideoTracks()[0] || null);
        setScreenStream(null);
        setSharing(false);
        myInfoRef.current.sharing = false;
        broadcastInfo();
    };

    const toggleScreen = async () => {
        if (sharing) {
            stopScreen();
            return;
        }
        try {
            const screen = await navigator.mediaDevices.getDisplayMedia({ video: true });
            const track = screen.getVideoTracks()[0];
            track.contentHint = 'detail';
            screenTrackRef.current = track;
            replaceVideoTrack(track);
            setScreenStream(screen);
            setSharing(true);
            myInfoRef.current.sharing = true;
            broadcastInfo();
            track.onended = stopScreen; // user clicked the browser's "Stop sharing"
        } catch (err) {
            console.log(err);
        }
    };

    const sendMessage = (e) => {
        e.preventDefault();
        if (!newMessage.trim()) return;
        socketRef.current?.emit('chat-message', newMessage, username);
        setNewMessage('');
    };

    const toggleChat = () => {
        showChatRef.current = !showChat;
        setShowChat(!showChat);
        setUnread(0);
    };

    const copyLink = async () => {
        await navigator.clipboard.writeText(window.location.href);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
    };

    const endCall = () => {
        socketRef.current?.disconnect();
        Object.values(peersRef.current).forEach((pc) => pc.close());
        peersRef.current = {};
        screenTrackRef.current?.stop();
        streamRef.current?.getTracks().forEach((t) => t.stop());
        navigate('/');
    };

    /* ---------------- Lobby ---------------- */
    if (inLobby) {
        return (
            <div className={styles.meetPage}>
                <div className={styles.lobby}>
                    <div className={styles.lobbyCard}>
                        <span className={styles.lobbyCode}>Room: {url}</span>
                        <h2>Enter the Lobby</h2>
                        <p>Choose a name and check your camera before joining.</p>

                        <input
                            className={styles.lobbyInput}
                            placeholder="Your name (e.g. Soham Ghodke)"
                            value={username}
                            onChange={(e) => setUsername(e.target.value)}
                            onKeyDown={(e) => e.key === 'Enter' && mediaChecked && joinMeeting()}
                            autoFocus
                        />

                        {mediaError && <p className={styles.mediaWarning}>{mediaError}</p>}

                        <button
                            className={styles.primaryBtn}
                            disabled={!username.trim() || !mediaChecked}
                            onClick={joinMeeting}
                        >
                            {mediaChecked ? 'Join Meeting' : 'Starting camera...'}
                        </button>
                    </div>

                    <div className={styles.lobbyPreview}>
                        <StreamVideo stream={localStream} muted mirror={MIRROR_SELF_VIEW} className={hasVideo ? '' : styles.videoHidden} />
                        {mediaChecked && !hasVideo && (
                            <div className={styles.avatarWrap}>
                                <div className={styles.avatar}>{getInitials(username || 'You')}</div>
                            </div>
                        )}
                        <span className={styles.previewLabel}>{username || 'You'}</span>
                    </div>
                </div>
            </div>
        );
    }

    /* ---------------- Meeting room ---------------- */
    const tiles = [
        {
            id: 'me',
            name: username.trim(),
            stream: screenStream || localStream,
            local: true,
            micOn,
            camOn,
            sharing,
            mirror: MIRROR_SELF_VIEW && !sharing,
        },
        ...peerIds.map((id) => {
            const info = peerInfo[id] || {};
            return {
                id,
                name: info.name || 'Guest',
                stream: remoteStreams[id],
                local: false,
                micOn: info.micOn ?? true,
                camOn: info.camOn ?? true,
                sharing: !!info.sharing,
                mirror: MIRROR_OTHERS,
            };
        }),
    ];

    const presenter = tiles.find((t) => t.sharing);
    const count = tiles.length;

    // every tile gets the same size, chosen to fill the available space
    const tileSize = bestTileSize(count, gridBox?.W, gridBox?.H, gridBox?.gap ?? 12);
    const gridTileStyle = { width: tileSize.w, height: tileSize.h };

    const renderTile = (t, style) => (
        <Tile
            key={t.id}
            style={style}
            name={t.name}
            stream={t.stream}
            local={t.local}
            micOn={t.micOn}
            camOn={t.camOn}
            sharing={t.sharing}
            mirror={t.mirror}
        />
    );

    return (
        <div className={styles.meetPage}>
            <div className={styles.room}>
                <div className={styles.roomTopBar}>
                    <div className={styles.roomTitle}>
                        <VideocamIcon sx={{ color: '#FF9839' }} /> Video Call
                        <span className={styles.participantCount}>{count} in call</span>
                    </div>
                    <button className={styles.copyBtn} onClick={copyLink}>
                        <ContentCopyIcon fontSize="small" />
                        {copied ? 'Link copied!' : `Room: ${url}`}
                    </button>
                </div>

                <div className={styles.roomBody}>
                    {count === 1 && (
                        <div className={styles.waitingHint}>
                            Waiting for others to join... share the room link.
                        </div>
                    )}

                    {presenter ? (
                        /* someone is presenting: big stage + small strip of everybody else */
                        <div className={styles.stage}>
                            <div className={styles.stageMain}>{renderTile(presenter)}</div>
                            <div className={styles.stageStrip}>
                                {tiles.filter((t) => t.id !== presenter.id).map((t) => renderTile(t))}
                            </div>
                        </div>
                    ) : (
                        <div className={styles.videoGrid} ref={setGridEl}>
                            {tiles.map((t) => renderTile(t, gridTileStyle))}
                        </div>
                    )}

                    {showChat && (
                        <div className={styles.chatPanel}>
                            <div className={styles.chatHeader}>Chat</div>
                            <div className={styles.chatMessages}>
                                {messages.length === 0 ? (
                                    <p className={styles.chatEmpty}>No messages yet</p>
                                ) : (
                                    messages.map((m, i) => (
                                        <div key={i} className={`${styles.chatMsg} ${m.mine ? styles.mine : ''}`}>
                                            <strong>{m.mine ? 'You' : m.sender}</strong>
                                            {m.text}
                                        </div>
                                    ))
                                )}
                                <div ref={chatEndRef} />
                            </div>
                            <form className={styles.chatInputRow} onSubmit={sendMessage}>
                                <input
                                    className={styles.lobbyInput}
                                    placeholder="Type a message"
                                    value={newMessage}
                                    onChange={(e) => setNewMessage(e.target.value)}
                                />
                                <button className={styles.sendBtn} type="submit" aria-label="Send">
                                    <SendIcon fontSize="small" />
                                </button>
                            </form>
                        </div>
                    )}
                </div>

                {/* Controls */}
                <div className={styles.controls}>
                    <button
                        className={`${styles.ctrlBtn} ${micOn ? '' : styles.off}`}
                        onClick={toggleMic}
                        disabled={!hasAudio}
                        title={hasAudio ? 'Microphone' : 'No microphone available'}
                        aria-label="Toggle microphone"
                    >
                        {micOn ? <MicIcon /> : <MicOffIcon />}
                    </button>
                    <button
                        className={`${styles.ctrlBtn} ${camOn ? '' : styles.off}`}
                        onClick={toggleCam}
                        disabled={!hasVideo}
                        title={hasVideo ? 'Camera' : 'No camera available'}
                        aria-label="Toggle camera"
                    >
                        {camOn ? <VideocamIcon /> : <VideocamOffIcon />}
                    </button>
                    {canShare && (
                        <button
                            className={`${styles.ctrlBtn} ${sharing ? styles.active : ''}`}
                            onClick={toggleScreen}
                            aria-label="Share screen"
                        >
                            {sharing ? <StopScreenShareIcon /> : <ScreenShareIcon />}
                        </button>
                    )}
                    <button className={`${styles.ctrlBtn} ${showChat ? styles.active : ''}`} onClick={toggleChat} aria-label="Toggle chat">
                        <ChatIcon />
                        {unread > 0 && <span className={styles.badge}>{unread}</span>}
                    </button>
                    <button className={`${styles.ctrlBtn} ${styles.endCall}`} onClick={endCall} aria-label="End call">
                        <CallEndIcon />
                    </button>
                </div>
            </div>
        </div>
    );
}