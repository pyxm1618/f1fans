
import React from 'react';
import { Routes, Route, useLocation } from 'react-router-dom';
import NavBar from './components/NavBar';
import HomePage from './pages/HomePage';
import { SportPage } from './sport/SportPage';

import PhoenixPage from './pages/PhoenixPage';
import ShowerBetPage from './pages/ShowerBetPage';
import NotFoundPage from './pages/NotFoundPage';
import { AnimatePresence, motion } from 'framer-motion';

const AnimatedRoutes: React.FC = () => {
  const location = useLocation();

  const professional = /^\/(?:race-center|schedule|standings|archive|analysis|data-sources)(?:\/|$)/.test(location.pathname);
  return (
    <AnimatePresence mode="wait">
      <motion.div
        key={location.pathname}
        initial={professional ? false : { opacity: 0, x: 20 }}
        animate={{ opacity: 1, x: 0 }}
        exit={professional ? {opacity:1,x:0} : { opacity: 0, x: -20 }}
        transition={{ duration: professional ? 0 : 0.2 }}
        className="min-h-screen"
      >
        <Routes location={location}>
          <Route path="/" element={<HomePage />} />
          <Route path="/standings" element={<SportPage view="standings"/>} />
          <Route path="/schedule" element={<SportPage view="schedule"/>} />
          <Route path="/race-center" element={<SportPage view="race-center"/>}/>
          <Route path="/race-center/:season/:round" element={<SportPage view="weekend"/>}/>
          <Route path="/analysis" element={<SportPage view="analysis"/>}/>
          <Route path="/archive" element={<SportPage view="archive"/>}/>
          <Route path="/archive/:group/:id" element={<SportPage view="archive"/>}/>
          <Route path="/data-sources" element={<SportPage view="data-sources"/>}/>
          <Route path="/phoenix" element={<PhoenixPage />} />
          <Route path="/shower-bet" element={<ShowerBetPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </motion.div>
    </AnimatePresence>
  );
};

import StructuredData from './components/StructuredData';

const App: React.FC = () => {
  return (
    <div className="bg-slate-900 min-h-screen text-white overflow-x-hidden selection:bg-red-500 selection:text-white">
      <StructuredData />
      <NavBar />
      <AnimatedRoutes />
    </div>
  );
};

export default App;
