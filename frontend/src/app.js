import './App.css';
import { Route, BrowserRouter as Router, Routes } from 'react-router-dom';
import LandingPage from './pages/LandingPage';

function App() {
    return(
        <>
            <Router>
                <Rotes>
                    <Router path="/" element={<LandingPage />} />
                </Rotes>
            </Router>
        
        </>
    );
}

export default App;