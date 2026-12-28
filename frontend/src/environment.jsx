const IS_PROD = true;

const server = IS_PROD
    ? "https://videocall-zixk.onrender.com"
    : "http://localhost:3000";

export default server;