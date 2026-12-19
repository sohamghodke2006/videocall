import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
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

export default function VideoMeet() {
    const { url } = useParams();
    const navigate = useNavigate();

    const localVideoRef = useRef(null);
    const streamRef = useRef(null);
    const chatEndRef = useRef(null);

    const [inLobby, setInLobby] = useState(true);
    const [username, setUsername] = useState('');
    const [micOn, setMicOn] = useState(true);
    const [camOn, setCamOn] = useState(true);
    const [sharing, setSharing] = useState(false);
    const [showChat, setShowChat] = useState(false);
    const [messages, setMessages] = useState([]);
    const [newMessage, setNewMessage] = useState('');
    const [unread, setUnread] = useState(0);
    const [copied, setCopied] = useState(false);

    // Remote participants: [{ id, stream }] - fill this from your WebRTC / socket code
    const [remoteVideos] = useState([]);

    // Get camera + mic once
    useEffect(() => {
        navigator.mediaDevices
            .getUserMedia({ video: true, audio: true })
            .then((stream) => {
                streamRef.current = stream;
                if (localVideoRef.current) localVideoRef.current.srcObject = stream;
            })
            .catch((err) => console.log('Media error:', err));

        return () => streamRef.current?.getTracks().forEach((t) => t.stop());
    }, []);

    // Re-attach the stream when the <video> element changes (lobby -> room)
    useEffect(() => {
        if (localVideoRef.current && streamRef.current) {
            localVideoRef.current.srcObject = streamRef.current;
        }
    }, [inLobby]);

    useEffect(() => {
        chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, [messages, showChat]);

    const toggleMic = () => {
        streamRef.current?.getAudioTracks().forEach((t) => (t.enabled = !micOn));
        setMicOn(!micOn);
    };

    const toggleCam = () => {
        streamRef.current?.getVideoTracks().forEach((t) => (t.enabled = !camOn));
        setCamOn(!camOn);
    };

    const toggleScreen = async () => {
        if (sharing) {
            localVideoRef.current.srcObject = streamRef.current;
            setSharing(false);
            return;
        }
        try {
            const screen = await navigator.mediaDevices.getDisplayMedia({ video: true });
            localVideoRef.current.srcObject = screen;
            setSharing(true);
            // TODO: replace the video track in your peer connections so others see it
            screen.getVideoTracks()[0].onended = () => {
                localVideoRef.current.srcObject = streamRef.current;
                setSharing(false);
            };
        } catch (err) {
            console.log(err);
        }
    };

    const sendMessage = (e) => {
        e.preventDefault();
        if (!newMessage.trim()) return;
        // TODO: also emit this through your socket
        setMessages((m) => [...m, { sender: username, text: newMessage, mine: true }]);
        setNewMessage('');
    };

    const toggleChat = () => {
        setShowChat((s) => !s);
        setUnread(0);
    };

    const copyLink = async () => {
        await navigator.clipboard.writeText(window.location.href);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
    };

    const endCall = () => {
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
                            onKeyDown={(e) => e.key === 'Enter' && username.trim() && setInLobby(false)}
                            autoFocus
                        />

                        <button
                            className="primaryBtn"
                            disabled={!username.trim()}
                            onClick={() => setInLobby(false)}
                        >
                            Join Meeting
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
                                    <video
                                        autoPlay
                                        playsInline
                                        ref={(el) => el && (el.srcObject = v.stream)}
                                    />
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