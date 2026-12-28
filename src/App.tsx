import { BrowserRouter, Route, Routes } from "react-router";
import { NotFound } from "./components/ui";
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
        {/* Keep worker/index.ts's list of pages in step with these routes. */}
        <Route
          path="*"
          element={
            <NotFound
              message="Page not found."
              back={{ to: "/", label: "Home", id: "home" }}
            />
          }
        />
      </Routes>
    </BrowserRouter>
  );
}
