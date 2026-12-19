import React, { useContext, useEffect, useState } from 'react'
import { AuthContext } from '../contexts/AuthContext'
import { useNavigate } from 'react-router-dom';
import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import Typography from '@mui/material/Typography';
import HomeIcon from '@mui/icons-material/Home';
import { IconButton } from '@mui/material';
import '../styles/history.css';

export default function History() {


    const { getHistoryOfUser } = useContext(AuthContext);

    const [meetings, setMeetings] = useState([])


    const routeTo = useNavigate();

    useEffect(() => {
        const fetchHistory = async () => {
            try {
                const history = await getHistoryOfUser();
                setMeetings(history);
            } catch {
                // IMPLEMENT SNACKBAR
            }
        }

        fetchHistory();
    }, [])

    let formatDate = (dateString) => {

        const date = new Date(dateString);
        const day = date.getDate().toString().padStart(2, "0");
        const month = (date.getMonth() + 1).toString().padStart(2, "0")
        const year = date.getFullYear();

        return `${day}/${month}/${year}`

    }

    return (
        <div className="historyPage">

            <div className="historyHeader">
                <IconButton onClick={() => {
                    routeTo("/home")
                }}>
                    <HomeIcon />
                </IconButton >
                <h2>Meeting History</h2>
                {meetings.length !== 0 && (
                    <span className="historyCount">{meetings.length} meetings</span>
                )}
            </div>

            <div className="historyList">
                {
                    (meetings.length !== 0) ? meetings.map((e, i) => {
                        return (
                            <Card key={i} variant="outlined">
                                <CardContent>
                                    <Typography sx={{ fontSize: 14 }} color="text.secondary" gutterBottom>
                                        Code: {e.meetingCode}
                                    </Typography>

                                    <Typography sx={{ mb: 1.5 }} color="text.secondary">
                                        Date: {formatDate(e.date)}
                                    </Typography>
                                </CardContent>
                            </Card>
                        )
                    }) : (
                        <div className="historyEmpty">
                            <h3>No meetings yet</h3>
                            <p>Meetings you join will show up here.</p>
                        </div>
                    )
                }
            </div>

        </div>
    )
}