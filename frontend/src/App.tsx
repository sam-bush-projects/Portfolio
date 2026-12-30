import React, { useState } from "react";
import { BrowserRouter as Router } from "react-router-dom";
import Header from "./components/Header";
import Footer from "./components/Footer";
import ConsentBanner from "./components/ConsentBanner";
import AppRoutes from "./AppRoutes";
import "./App.css";
import theme from "./theme";
import { ThemeProvider } from "@mui/material/styles";

const App: React.FC = () => {
  const [cookieSettingsOpen, setCookieSettingsOpen] = useState(false);

  return (
    <ThemeProvider theme={theme}>
      <Router>
        <Header />
        <AppRoutes />
        <Footer onCookieSettings={() => setCookieSettingsOpen(true)} />
        <ConsentBanner
          reopened={cookieSettingsOpen}
          onChoose={() => setCookieSettingsOpen(false)}
        />
      </Router>
    </ThemeProvider>
  );
};

export default App;
