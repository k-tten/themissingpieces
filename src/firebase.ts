import { initializeApp } from "firebase/app";
import {
    GoogleAuthProvider,
    getAuth,
} from "firebase/auth";
import {
    getDatabase,
    ref,
} from "firebase/database";

const firebaseConfig = {
    apiKey: "AIzaSyCwSzgahdq0O0q2-LC88cY01rS4jv_0OJY",
    authDomain: "themissingpieces-69539.firebaseapp.com",
    databaseURL: "https://themissingpieces-69539-default-rtdb.firebaseio.com",
    projectId: "themissingpieces-69539",
    storageBucket: "themissingpieces-69539.firebasestorage.app",
    messagingSenderId: "211460105338",
    appId: "1:211460105338:web:6100754e10228b3a65c7c3",
};

const app = initializeApp(firebaseConfig);

export const auth = getAuth(app);
export const database = getDatabase(app);
export const roomsRef = ref(database, "rooms");
export const googleProvider = new GoogleAuthProvider();
