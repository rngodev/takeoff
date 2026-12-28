import { BrowserRouter, Route, Routes } from "react-router";
import { SignIn, SignUp } from "./pages/Auth";
import Home from "./pages/Home";
import Pundit from "./pages/Pundit";
import Pundits from "./pages/Pundits";
import Take from "./pages/Take";
import Takes from "./pages/Takes";

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/pundits" element={<Pundits />} />
        <Route path="/pundits/:slug" element={<Pundit />} />
        <Route path="/takes" element={<Takes />} />
        <Route path="/takes/:slug" element={<Take />} />
        <Route path="/sign-in" element={<SignIn />} />
        <Route path="/sign-up" element={<SignUp />} />
      </Routes>
    </BrowserRouter>
  );
}
