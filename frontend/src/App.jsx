import { BrowserRouter as Router, Routes, Route, Link, Navigate, useLocation } from 'react-router-dom';
import RouteFinderMap from './pages/RouteFinderMap';
import MLDashboard from './pages/MLDashboard';
import { Map, Cpu } from 'lucide-react';

const NavLinks = () => {
  const location = useLocation();
  return (
    <div className="flex gap-4">
      <Link 
        to="/" 
        className={`flex items-center gap-2 px-3 py-1.5 rounded-lg transition-colors ${location.pathname === '/' ? 'bg-primary-600/20 text-primary-400 font-medium' : 'text-gray-400 hover:text-white'}`}
      >
        <Map className="w-5 h-5" /> Map
      </Link>
      <Link 
        to="/ml-dashboard" 
        className={`flex items-center gap-2 px-3 py-1.5 rounded-lg transition-colors ${location.pathname === '/ml-dashboard' ? 'bg-purple-600/20 text-purple-400 font-medium' : 'text-gray-400 hover:text-white'}`}
      >
        <Cpu className="w-5 h-5" /> ML Details
      </Link>
    </div>
  );
};

function App() {
  return (
    <Router>
      <div className="min-h-screen flex flex-col bg-dark-900 text-gray-100 font-sans">
        <nav className="bg-dark-800/80 backdrop-blur-lg border-b border-dark-700 sticky top-0 z-50">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="flex justify-between h-16 items-center">
              <Link to="/" className="flex items-center gap-2 text-xl font-bold text-white hover:text-primary-400 transition-colors">
                <div className="p-2 bg-primary-600/20 rounded-lg">
                  <Map className="w-6 h-6 text-primary-500" />
                </div>
                Route Finder
              </Link>
              <NavLinks />
            </div>
          </div>
        </nav>
        <main className="flex-1 w-full relative">
          <Routes>
            <Route path="/" element={<RouteFinderMap />} />
            <Route path="/ml-dashboard" element={<MLDashboard />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </main>
      </div>
    </Router>
  );
}

export default App;
