import { useEffect, useRef, useState } from 'react';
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
import '../styles/videoMeet.css';

// Your backend runs on port 3000 (PORT is not set in .env, so app.js falls back to 3000)
const SERVER_URL = 'http://localhost:3000';

// STUN finds your public address. For users on different networks add a TURN server here too.
const ICE_CONFIG = {
    iceServers: [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' },
    ],
};

// One remote participant's video
function RemoteVideo({ stream }) {
    const ref = useRef(null);
    useEffect(() => {
        if (ref.current) ref.current.srcObject = stream;
    }, [stream]);
    return <video ref={ref} autoPlay playsInline />;
}

export default function VideoMeet() {
    const { url } = useParams();
    const navigate = useNavigate();

    const localVideoRef = useRef(null);
    const streamRef = useRef(null);         // my camera + mic
    const screenTrackRef = useRef(null);
    const socketRef = useRef(null);
    const socketIdRef = useRef(null);
    const peersRef = useRef({});            // socketId -> RTCPeerConnection
    const pendingIceRef = useRef({});       // socketId -> ICE candidates that arrived too early
    const showChatRef = useRef(false);
    const chatEndRef = useRef(null);

    const [inLobby, setInLobby] = useState(true);
    const [mediaChecked, setMediaChecked] = useState(false);
    const [username, setUsername] = useState('');
    const [micOn, setMicOn] = useState(true);
    const [camOn, setCamOn] = useState(true);
    const [sharing, setSharing] = useState(false);
    const [showChat, setShowChat] = useState(false);
    const [messages, setMessages] = useState([]);
    const [newMessage, setNewMessage] = useState('');
    const [unread, setUnread] = useState(0);
    const [copied, setCopied] = useState(false);
    const [remoteVideos, setRemoteVideos] = useState([]); // [{ id, stream }]

    /* ---------- camera + mic ---------- */
    useEffect(() => {
        let cancelled = false;

        navigator.mediaDevices
            .getUserMedia({ video: true, audio: true })
            .then((stream) => {
                if (cancelled) {
                    stream.getTracks().forEach((t) => t.stop());
                    return;
                }
                streamRef.current = stream;
                if (localVideoRef.current) localVideoRef.current.srcObject = stream;
                setMediaChecked(true);
            })
            .catch((err) => {
                console.log('Media error:', err);
                if (!cancelled) setMediaChecked(true); // allow joining without camera
            });

        return () => {
            cancelled = true;
            streamRef.current?.getTracks().forEach((t) => t.stop());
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

    // re-attach my video when the <video> element changes (lobby -> room)
    useEffect(() => {
        if (localVideoRef.current && streamRef.current) {
            localVideoRef.current.srcObject = sharing && screenTrackRef.current
                ? new MediaStream([screenTrackRef.current])
                : streamRef.current;
        }
    }, [inLobby]);

    useEffect(() => {
        chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, [messages, showChat]);

    /* ---------- WebRTC helpers ---------- */
    const addRemoteStream = (id, stream) => {
        setRemoteVideos((prev) =>
            prev.some((v) => v.id === id)
                ? prev.map((v) => (v.id === id ? { ...v, stream } : v))
                : [...prev, { id, stream }]
        );
    };

    const createPeer = (id) => {
        if (peersRef.current[id]) return peersRef.current[id];

        const pc = new RTCPeerConnection(ICE_CONFIG);

        pc.onicecandidate = (e) => {
            if (e.candidate) {
                socketRef.current.emit('signal', id, JSON.stringify({ ice: e.candidate }));
            }
        };

        pc.ontrack = (e) => {
            if (e.streams && e.streams[0]) addRemoteStream(id, e.streams[0]);
        };

        const stream = streamRef.current;
        if (stream) {
            stream.getTracks().forEach((t) => pc.addTrack(t, stream));
            // if I am currently sharing my screen, new people should see the screen
            if (screenTrackRef.current) {
                const sender = pc.getSenders().find((s) => s.track && s.track.kind === 'video');
                sender?.replaceTrack(screenTrackRef.current);
            }
        } else {
            // no camera/mic: still be able to receive
            pc.addTransceiver('audio', { direction: 'recvonly' });
            pc.addTransceiver('video', { direction: 'recvonly' });
        }

        peersRef.current[id] = pc;
        return pc;
    };

    const handleUserJoined = (joinedId, clients) => {
        // make a connection object for everybody else in the room
        clients.forEach((clientId) => {
            if (clientId !== socketIdRef.current) createPeer(clientId);
        });

        // I am the new user -> I send an offer to everybody already there
        if (joinedId === socketIdRef.current) {
            clients.forEach(async (clientId) => {
                if (clientId === socketIdRef.current) return;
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
        const pc = peersRef.current[fromId] || createPeer(fromId);

        try {
            if (signal.sdp) {
                await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));

                // apply ICE candidates that arrived before the description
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
        setRemoteVideos((prev) => prev.filter((v) => v.id !== id));
    };

    const handleChat = (data, sender, senderId) => {
        const mine = senderId === socketIdRef.current;
        setMessages((m) => [...m, { sender, text: data, mine }]);
        if (!mine && !showChatRef.current) setUnread((u) => u + 1);
    };

    /* ---------- join the room ---------- */
    const joinMeeting = () => {
        if (!username.trim()) return;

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
        streamRef.current?.getAudioTracks().forEach((t) => (t.enabled = !micOn));
        setMicOn(!micOn);
    };

    const toggleCam = () => {
        streamRef.current?.getVideoTracks().forEach((t) => (t.enabled = !camOn));
        setCamOn(!camOn);
    };

    const replaceVideoTrack = (track) => {
        Object.values(peersRef.current).forEach((pc) => {
            const sender = pc.getSenders().find((s) => s.track && s.track.kind === 'video');
            sender?.replaceTrack(track);
        });
    };

    const stopScreen = () => {
        screenTrackRef.current?.stop();
        screenTrackRef.current = null;
        const cam = streamRef.current?.getVideoTracks()[0];
        if (cam) replaceVideoTrack(cam);
        if (localVideoRef.current) localVideoRef.current.srcObject = streamRef.current;
        setSharing(false);
    };

    const toggleScreen = async () => {
        if (sharing) {
            stopScreen();
            return;
        }
        try {
            const screen = await navigator.mediaDevices.getDisplayMedia({ video: true });
            const track = screen.getVideoTracks()[0];
            screenTrackRef.current = track;
            replaceVideoTrack(track);
            if (localVideoRef.current) localVideoRef.current.srcObject = screen;
            setSharing(true);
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
            <div className="meetPage">
                <div className="lobby">
                    <div className="lobbyCard">
                        <span className="lobbyCode">Room: {url}</span>
                        <h2>Enter the Lobby</h2>
                        <p>Choose a name and check your camera before joining.</p>

                        <input
                            className="lobbyInput"
                            placeholder="Your name"
                            value={username}
                            onChange={(e) => setUsername(e.target.value)}
                            onKeyDown={(e) => e.key === 'Enter' && mediaChecked && joinMeeting()}
                            autoFocus
                        />

                        <button
                            className="primaryBtn"
                            disabled={!username.trim() || !mediaChecked}
                            onClick={joinMeeting}
                        >
                            {mediaChecked ? 'Join Meeting' : 'Starting camera...'}
                        </button>
                    </div>

                    <div className="lobbyPreview">
                        <video ref={localVideoRef} autoPlay muted playsInline />
                        <span className="previewLabel">{username || 'You'}</span>
                    </div>
                </div>
            </div>
        );
    }

    /* ---------------- Meeting room ---------------- */
    return (
        <div className="meetPage">
            <div className="room">
                <div className="roomTopBar">
                    <div className="roomTitle">
                        <VideocamIcon sx={{ color: '#FF9839' }} /> Video Call
                    </div>
                    <button className="copyBtn" onClick={copyLink}>
                        <ContentCopyIcon fontSize="small" />
                        {copied ? 'Link copied!' : `Room: ${url}`}
                    </button>
                </div>

                <div className="roomBody">
                    <div className="videoGrid">
                        {remoteVideos.length === 0 ? (
                            <div className="emptyState">
                                <h3>Waiting for others to join...</h3>
                                <p>Share the room link so people can join you.</p>
                            </div>
                        ) : (
                            remoteVideos.map((v) => (
                                <div className="videoTile" key={v.id}>
                                    <RemoteVideo stream={v.stream} />
                                </div>
                            ))
                        )}
                    </div>

                    {showChat && (
                        <div className="chatPanel">
                            <div className="chatHeader">Chat</div>
                            <div className="chatMessages">
                                {messages.length === 0 ? (
                                    <p className="chatEmpty">No messages yet</p>
                                ) : (
                                    messages.map((m, i) => (
                                        <div key={i} className={`chatMsg ${m.mine ? 'mine' : ''}`}>
                                            <strong>{m.mine ? 'You' : m.sender}</strong>
                                            {m.text}
                                        </div>
                                    ))
                                )}
                                <div ref={chatEndRef} />
                            </div>
                            <form className="chatInputRow" onSubmit={sendMessage}>
                                <input
                                    className="lobbyInput"
                                    placeholder="Type a message"
                                    value={newMessage}
                                    onChange={(e) => setNewMessage(e.target.value)}
                                />
                                <button className="sendBtn" type="submit" aria-label="Send">
                                    <SendIcon fontSize="small" />
                                </button>
                            </form>
                        </div>
                    )}
                </div>

                {/* Your own video */}
                <video
                    className={`localVideo ${sharing ? 'sharing' : ''}`}
                    ref={localVideoRef}
                    autoPlay
                    muted
                    playsInline
                />

                {/* Controls */}
                <div className="controls">
                    <button className={`ctrlBtn ${micOn ? '' : 'off'}`} onClick={toggleMic} aria-label="Toggle microphone">
                        {micOn ? <MicIcon /> : <MicOffIcon />}
                    </button>
                    <button className={`ctrlBtn ${camOn ? '' : 'off'}`} onClick={toggleCam} aria-label="Toggle camera">
                        {camOn ? <VideocamIcon /> : <VideocamOffIcon />}
                    </button>
                    <button className={`ctrlBtn ${sharing ? 'active' : ''}`} onClick={toggleScreen} aria-label="Share screen">
                        {sharing ? <StopScreenShareIcon /> : <ScreenShareIcon />}
                    </button>
                    <button className={`ctrlBtn ${showChat ? 'active' : ''}`} onClick={toggleChat} aria-label="Toggle chat">
                        <ChatIcon />
                        {unread > 0 && <span className="badge">{unread}</span>}
                    </button>
                    <button className="ctrlBtn endCall" onClick={endCall} aria-label="End call">
                        <CallEndIcon />
                    </button>
                </div>
            </div>
        </div>
    );
}