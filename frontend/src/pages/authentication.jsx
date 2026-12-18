import * as React from 'react';
import { Link as RouterLink } from 'react-router-dom';
import Button from '@mui/material/Button';
import TextField from '@mui/material/TextField';
import Alert from '@mui/material/Alert';
import Snackbar from '@mui/material/Snackbar';
import IconButton from '@mui/material/IconButton';
import InputAdornment from '@mui/material/InputAdornment';
import VideocamOutlinedIcon from '@mui/icons-material/VideocamOutlined';
import Visibility from '@mui/icons-material/Visibility';
import VisibilityOff from '@mui/icons-material/VisibilityOff';
import { createTheme, ThemeProvider } from '@mui/material/styles';
import { AuthContext } from '../contexts/AuthContext';
import '../styles/authentication.css';

const theme = createTheme({
    palette: { primary: { main: '#D97500' } },
    typography: { fontFamily: '"Inter", "Segoe UI", Roboto, sans-serif' },
});

export default function Authentication() {
    const [username, setUsername] = React.useState('');
    const [password, setPassword] = React.useState('');
    const [name, setName] = React.useState('');
    const [error, setError] = React.useState('');
    const [message, setMessage] = React.useState('');
    const [formState, setFormState] = React.useState(0); // 0 = sign in, 1 = sign up
    const [open, setOpen] = React.useState(false);
    const [showPassword, setShowPassword] = React.useState(false);
    const [loading, setLoading] = React.useState(false);

    const { handleRegister, handleLogin } = React.useContext(AuthContext);

    const switchForm = (state) => {
        setFormState(state);
        setError('');
    };

    const handleAuth = async (e) => {
        e.preventDefault();
        setLoading(true);
        try {
            if (formState === 0) {
                await handleLogin(username, password);
            } else {
                const result = await handleRegister(name, username, password);
                setMessage(result);
                setOpen(true);
                setError('');
                setUsername('');
                setPassword('');
                setName('');
                setFormState(0);
            }
        } catch (err) {
            console.log(err);
            setError(err?.response?.data?.message || 'Something went wrong. Please try again.');
        } finally {
            setLoading(false);
        }
    };

    return (
        <ThemeProvider theme={theme}>
            <div className="authPage">
                <div className="authCard">
                    <div className="authLogo">
                        <VideocamOutlinedIcon fontSize="large" />
                    </div>

                    <h1 className="authTitle">
                        {formState === 0 ? 'Welcome back' : 'Create account'}
                    </h1>
                    <p className="authSubtitle">
                        {formState === 0
                            ? 'Sign in to continue to Video Call'
                            : 'Join Video Call and connect with everyone'}
                    </p>

                    <div className="authToggle">
                        <button
                            type="button"
                            className={formState === 0 ? 'active' : ''}
                            onClick={() => switchForm(0)}
                        >
                            Sign In
                        </button>
                        <button
                            type="button"
                            className={formState === 1 ? 'active' : ''}
                            onClick={() => switchForm(1)}
                        >
                            Sign Up
                        </button>
                    </div>

                    <form className="authForm" onSubmit={handleAuth} noValidate>
                        {formState === 1 && (
                            <TextField
                                margin="normal"
                                required
                                fullWidth
                                id="fullname"
                                label="Full Name"
                                name="fullname"
                                value={name}
                                autoFocus
                                onChange={(e) => setName(e.target.value)}
                            />
                        )}

                        <TextField
                            margin="normal"
                            required
                            fullWidth
                            id="username"
                            label="Username"
                            name="username"
                            value={username}
                            autoFocus={formState === 0}
                            onChange={(e) => setUsername(e.target.value)}
                        />

                        <TextField
                            margin="normal"
                            required
                            fullWidth
                            id="password"
                            name="password"
                            label="Password"
                            type={showPassword ? 'text' : 'password'}
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            InputProps={{
                                endAdornment: (
                                    <InputAdornment position="end">
                                        <IconButton
                                            aria-label="toggle password visibility"
                                            onClick={() => setShowPassword((s) => !s)}
                                            edge="end"
                                        >
                                            {showPassword ? <VisibilityOff /> : <Visibility />}
                                        </IconButton>
                                    </InputAdornment>
                                ),
                            }}
                        />

                        {error && (
                            <Alert severity="error" className="authError">
                                {error}
                            </Alert>
                        )}

                        <Button
                            type="submit"
                            fullWidth
                            variant="contained"
                            className="authSubmit"
                            disabled={loading}
                        >
                            {loading ? 'Please wait...' : formState === 0 ? 'Login' : 'Register'}
                        </Button>
                    </form>

                    <p className="authFooter">
                        {formState === 0 ? "Don't have an account? " : 'Already have an account? '}
                        <button type="button" onClick={() => switchForm(formState === 0 ? 1 : 0)}>
                            {formState === 0 ? 'Sign Up' : 'Sign In'}
                        </button>
                    </p>

                    <p className="authFooter authBack">
                        <RouterLink to="/">← Back to home</RouterLink>
                    </p>
                </div>
            </div>

            <Snackbar
                open={open}
                autoHideDuration={4000}
                onClose={() => setOpen(false)}
                message={message}
            />
        </ThemeProvider>
    );
}