import axios from "axios";
import { createContext, useState } from "react";
import { useNavigate } from "react-router-dom";

export const AuthContext = createContext({});

const client = axios.create({ baseURL: "http://localhost:3000/api/v1/users" });

export const AuthProvider = ({ children }) => {
  const [userData, setUserData] = useState(null);
  const router = useNavigate();

  const handleRegister = async (name, username, password) => {
    const res = await client.post("/register", { name, username, password });
    if (res.status === 201) return res.data.message;
  };

  const handleLogin = async (username, password) => {
    const res = await client.post("/login", { username, password });
    if (res.status === 200) {
      localStorage.setItem("token", res.data.token);
      router("/home");
    }
  };

  return (
    <AuthContext.Provider value={{ userData, setUserData, handleRegister, handleLogin }}>
      {children}
    </AuthContext.Provider>
  );
};