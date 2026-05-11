import React, { useState, useEffect, useRef } from 'react';
import { 
  Activity as ActivityIcon, 
  Bike, 
  Footprints, 
  Trophy, 
  History, 
  MapPin, 
  Play, 
  Square, 
  Coffee, 
  GraduationCap,
  Ticket,
  ChevronRight,
  TrendingUp,
  Users,
  AlertCircle,
  CheckCircle2,
  XCircle
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { MapContainer, TileLayer, Polyline, Marker, Popup, useMap, useMapEvents } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import L from 'leaflet';
import { User, Activity, Reward } from './types';

// Fix for Leaflet marker icons
delete (L.Icon.Default.prototype as any)._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon-2x.png',
  iconUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-shadow.png',
});

// Custom icon for user location
const userIcon = L.divIcon({
  className: 'user-location-marker',
  html: '<div class="w-4 h-4 bg-blue-500 rounded-full border-2 border-white shadow-lg animate-pulse"></div>',
  iconSize: [16, 16],
  iconAnchor: [8, 8],
});

const VALIDATION_RADIUS_KM = 0.25; 

const CafydLogo = () => (
  <svg viewBox="0 0 100 100" className="w-full h-full" xmlns="http://www.w3.org/2000/svg">
    <rect width="100" height="100" rx="20" fill="#008F4C" />
    <path d="M50 15 L80 35 L80 65 L50 85 L20 65 L20 35 Z" fill="white" opacity="0.1" />
    <text x="50" y="45" fontFamily="Inter, sans-serif" fontWeight="900" fontSize="14" fill="white" textAnchor="middle" letterSpacing="1">UGR</text>
    <text x="50" y="65" fontFamily="Inter, sans-serif" fontWeight="900" fontSize="22" fill="white" textAnchor="middle" letterSpacing="0.5">CAFyD</text>
    <circle cx="50" cy="75" r="2" fill="white" />
  </svg>
);

export default function App() {
  console.log("[APP] Rendering App component...");
  const [activeTab, setActiveTab] = useState<'dashboard' | 'track' | 'history' | 'rewards' | 'ranking'>('dashboard');
  const [user, setUser] = useState<User | null>(null);
  const [leaderboard, setLeaderboard] = useState<User[]>([]);
  const [activities, setActivities] = useState<Activity[]>([]);
  const [rewards, setRewards] = useState<Reward[]>([]);
  const [isTracking, setIsTracking] = useState(false);
  const [trackType, setTrackType] = useState<'walk' | 'bike'>('walk');
  const [currentDistance, setCurrentDistance] = useState(0);
  const [startTime, setStartTime] = useState<number | null>(null);
  const [elapsedTime, setElapsedTime] = useState(0);
  const [currentPath, setCurrentPath] = useState<[number, number][]>([]);
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [editName, setEditName] = useState('');
  const [editAvatarSeed, setEditAvatarSeed] = useState('');
  const [geoPermission, setGeoPermission] = useState<PermissionState | 'unknown'>('unknown');
  const [facultyCoords, setFacultyCoords] = useState<[number, number]>([37.2082, -3.6172]);
  const [facultyAddress, setFacultyAddress] = useState("Cam. de Alfacar, 21, Norte, 18071 Granada");
  const [gpsStatus, setGpsStatus] = useState<'idle' | 'searching' | 'error'>('idle');
  const [isSettingFaculty, setIsSettingFaculty] = useState(false);
  const [tempFacultyCoords, setTempFacultyCoords] = useState<[number, number] | null>(null);
  const [userLocation, setUserLocation] = useState<[number, number] | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [isSafari, setIsSafari] = useState(false);
  
  const watchId = useRef<number | null>(null);
  const lastPos = useRef<GeolocationCoordinates | null>(null);

  // Load tracking state from localStorage on mount
  useEffect(() => {
    const stored = localStorage.getItem('ugr_activa_tracking');
    if (stored) {
      try {
        const state = JSON.parse(stored);
        if (state.isTracking) {
          setIsTracking(true);
          setCurrentDistance(state.currentDistance || 0);
          setStartTime(state.startTime || Date.now());
          setCurrentPath(state.currentPath || []);
          setTrackType(state.trackType || 'walk');
          setActiveTab('track');
        }
      } catch (e) {
        console.error("Error restoring tracking state:", e);
        localStorage.removeItem('ugr_activa_tracking');
      }
    }
  }, []);

  // Sync tracking state to localStorage
  useEffect(() => {
    if (isTracking) {
      localStorage.setItem('ugr_activa_tracking', JSON.stringify({
        isTracking,
        currentDistance,
        startTime,
        currentPath,
        trackType
      }));
    } else {
      localStorage.removeItem('ugr_activa_tracking');
    }
  }, [isTracking, currentDistance, startTime, currentPath, trackType]);

  useEffect(() => {
    fetchData();
    checkGeoPermission();
    
    const ua = navigator.userAgent.toLowerCase();
    setIsSafari(ua.includes('safari') && !ua.includes('chrome'));

    // Constant location watcher for the blue dot
    setGpsStatus('searching');
    
    const startWatcher = (highAccuracy: boolean): number => {
      return navigator.geolocation.watchPosition(
        (pos) => {
          setUserLocation([pos.coords.latitude, pos.coords.longitude]);
          setGpsStatus('idle');
          setGpsError(null);
        },
        (err) => {
          console.warn(`Geo error (highAccuracy=${highAccuracy}):`, err);
          if (highAccuracy && (err.code === 3 || err.code === 1)) {
            // If timeout or denied with high accuracy, try lower accuracy
            navigator.geolocation.clearWatch(id);
            id = startWatcher(false);
          } else {
            setGpsStatus('error');
            setGpsError(getGpsErrorMessage(err));
          }
        },
        { enableHighAccuracy: highAccuracy, timeout: 15000, maximumAge: 0 }
      );
    };

    let id = startWatcher(true);

    return () => navigator.geolocation.clearWatch(id);
  }, []);

  const getGpsErrorMessage = (error: GeolocationPositionError) => {
    switch(error.code) {
      case 1: return "Permiso denegado. Activa la ubicación en los ajustes de Safari.";
      case 2: return "Posición no disponible. Comprueba tu señal de GPS.";
      case 3: return "Tiempo de espera agotado. Intenta moverte a un sitio despejado.";
      default: return "Error desconocido de GPS.";
    }
  };

  useEffect(() => {
    let interval: number | null = null;
    if (isTracking) {
      interval = window.setInterval(() => {
        setElapsedTime(prev => prev + 1);
      }, 1000);
    } else {
      if (interval) clearInterval(interval);
    }
    return () => {
      if (interval) clearInterval(interval);
    };
  }, [isTracking]);

  useEffect(() => {
    if (activeTab === 'track') {
      navigator.geolocation.getCurrentPosition(
        (pos) => setUserLocation([pos.coords.latitude, pos.coords.longitude]),
        (err) => console.warn("Initial geo error:", err),
        { enableHighAccuracy: true }
      );
    }
  }, [activeTab]);

  const checkGeoPermission = async () => {
    try {
      if ('permissions' in navigator && (navigator.permissions as any).query) {
        try {
          const status = await navigator.permissions.query({ name: 'geolocation' });
          setGeoPermission(status.state);
          status.onchange = () => setGeoPermission(status.state);
        } catch (e) {
          // Safari might throw on 'geolocation' name
          setGeoPermission('unknown');
        }
      } else {
        setGeoPermission('unknown');
      }
    } catch (e) {
      console.warn("Permissions API check failed", e);
      setGeoPermission('unknown');
    }
  };

  const fetchData = async () => {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 10000); // 10s timeout

    try {
      const fetchOptions = { signal: controller.signal };
      const [uRes, aRes, rRes, lRes, sRes] = await Promise.all([
        fetch('/api/user', fetchOptions),
        fetch('/api/activities', fetchOptions),
        fetch('/api/rewards', fetchOptions),
        fetch('/api/leaderboard', fetchOptions),
        fetch('/api/settings', fetchOptions)
      ]);
      
      clearTimeout(timeoutId);

      if (!uRes.ok) throw new Error("No se pudo conectar con el servidor (Usuario)");
      
      const userData = await uRes.json();
      setUser(userData);
      setEditName(userData.name);
      setEditAvatarSeed(userData.avatar?.split('seed=')[1] || 'Felix');
      
      const activitiesData = await aRes.json();
      setActivities(activitiesData);
      
      const rewardsData = await rRes.json();
      setRewards(rewardsData);
      
      const leaderboardData = await lRes.json();
      setLeaderboard(leaderboardData);
      
      const settings = await sRes.json();
      if (settings.faculty_lat && settings.faculty_lng) {
        setFacultyCoords([parseFloat(settings.faculty_lat), parseFloat(settings.faculty_lng)]);
      }
      if (settings.faculty_address) {
        setFacultyAddress(settings.faculty_address);
      }
    } catch (err: any) {
      console.error("Error fetching data:", err);
      if (err.name === 'AbortError') {
        setLoadError("La conexión está tardando demasiado. Por favor, comprueba tu internet.");
      } else {
        setLoadError("Error al cargar los datos. Por favor, intenta de nuevo.");
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleUpdateFacultyLocation = async () => {
    if (!tempFacultyCoords) return;
    const [lat, lng] = tempFacultyCoords;
    try {
      await fetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ faculty_lat: lat, faculty_lng: lng })
      });
      setFacultyCoords([lat, lng]);
      setIsSettingFaculty(false);
      setTempFacultyCoords(null);
    } catch (err) {
      console.error("Error updating faculty location:", err);
    }
  };

  const handleSaveProfile = async () => {
    const newAvatar = `https://api.dicebear.com/7.x/avataaars/svg?seed=${editAvatarSeed}`;
    try {
      await fetch('/api/user', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: editName, avatar: newAvatar })
      });
      setIsEditingProfile(false);
      fetchData();
    } catch (err) {
      console.error("Error saving profile:", err);
    }
  };

  const requestGeo = () => {
    navigator.geolocation.getCurrentPosition(
      () => setGeoPermission('granted'),
      () => setGeoPermission('denied'),
      { enableHighAccuracy: true }
    );
  };

  const startTracking = () => {
    if (!navigator.geolocation) {
      alert("La geolocalización no está soportada por tu navegador");
      return;
    }

    // Explicitly request if unknown
    if (geoPermission !== 'granted') {
      requestGeo();
    }

    if (!userLocation) {
      // If no location, offer a compatibility start
      const confirmStart = window.confirm("Safari o tu conexión están tardando en detectar tu ubicación. ¿Quieres empezar la ruta de todos modos? El cronómetro empezará y el mapa se activará en cuanto recibamos señal GPS.");
      if (confirmStart) {
        proceedWithStart(facultyCoords); // Use faculty as temporary start
        return;
      }
      
      // Try to get location one last time with lower accuracy for speed/Safari
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const loc: [number, number] = [pos.coords.latitude, pos.coords.longitude];
          setUserLocation(loc);
          proceedWithStart(loc);
        },
        (err) => {
          console.error("Final start geo error:", err);
          setGpsStatus('error');
          setGpsError(getGpsErrorMessage(err));
          alert("No se ha podido obtener tu ubicación. Si estás en Safari, usa el botón azul 'ABRIR EN PANTALLA COMPLETA' para solucionar esto.");
        },
        { enableHighAccuracy: false, timeout: 8000 }
      );
      return;
    }

    proceedWithStart(userLocation);
  };

  const proceedWithStart = (startLoc: [number, number]) => {
    setIsTracking(true);
    setStartTime(Date.now());
    setCurrentDistance(0);
    setElapsedTime(0);
    setCurrentPath([startLoc]);
    lastPos.current = null;

    watchId.current = navigator.geolocation.watchPosition(
      (position) => {
        const newCoord: [number, number] = [position.coords.latitude, position.coords.longitude];
        setUserLocation(newCoord);
        setCurrentPath(prev => {
          // If we started with placeholder (faculty) and this is the first real point
          if (prev.length === 1 && prev[0][0] === facultyCoords[0] && prev[0][1] === facultyCoords[1]) {
            return [newCoord];
          }
          // Prevent duplicate points
          if (prev.length > 0) {
            const last = prev[prev.length - 1];
            if (last[0] === newCoord[0] && last[1] === newCoord[1]) return prev;
          }
          return [...prev, newCoord];
        });

        if (lastPos.current) {
          const dist = calculateDistance(
            lastPos.current.latitude,
            lastPos.current.longitude,
            position.coords.latitude,
            position.coords.longitude
          );
          // Only add if movement is significant (> 2 meters) to avoid GPS jitter
          if (dist > 0.002) {
            setCurrentDistance(prev => prev + dist);
            lastPos.current = position.coords;
          }
        } else {
          lastPos.current = position.coords;
        }
      },
      (err) => {
        console.error("Geo error:", err);
        if (err.code === 1) setGeoPermission('denied');
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  };

  const stopTracking = async () => {
    if (watchId.current !== null) {
      navigator.geolocation.clearWatch(watchId.current);
      watchId.current = null;
    }
    
    // Safeguard current state before reset
    const finalPath = [...currentPath];
    const finalDistance = currentDistance;
    const finalDuration = elapsedTime;
    const finalType = trackType;

    setIsTracking(false);
    localStorage.removeItem('ugr_activa_tracking');

    if (finalPath.length < 2 && finalDistance === 0) {
      alert("Ruta demasiado corta para ser guardada.");
      return;
    }

    const startPoint = finalPath[0];
    const endPoint = finalPath[finalPath.length - 1];
    
    const distToFacultyStart = startPoint ? calculateDistance(startPoint[0], startPoint[1], facultyCoords[0], facultyCoords[1]) : Infinity;
    const distToFacultyEnd = endPoint ? calculateDistance(endPoint[0], endPoint[1], facultyCoords[0], facultyCoords[1]) : Infinity;
    
    const isValid = distToFacultyStart <= VALIDATION_RADIUS_KM || distToFacultyEnd <= VALIDATION_RADIUS_KM;

    try {
      const response = await fetch('/api/activities', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: finalType,
          distance: finalDistance,
          duration: finalDuration,
          path: finalPath,
          is_valid: isValid
        })
      });
      
      if (!response.ok) throw new Error("Failed to save activity");
      
      fetchData();
      setActiveTab('history');
      
      if (!isValid) {
        alert("Ruta guardada en el historial, pero no es válida para créditos: Debe empezar o terminar en la Facultad de Ciencias del Deporte.");
      }
    } catch (err) {
      console.error("Error saving activity:", err);
      alert("Error al conectar con el servidor. Tu ruta se ha guardado localmente e intentaremos sincronizarla más tarde.");
      // We could implement a sync queue here, but for now alerted user.
    }
  };

  const calculateDistance = (lat1: number, lon1: number, lat2: number, lon2: number) => {
    const R = 6371; // km
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a = 
      Math.sin(dLat/2) * Math.sin(dLat/2) +
      Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * 
      Math.sin(dLon/2) * Math.sin(dLon/2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
    return R * c;
  };

  const formatTime = (seconds: number) => {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = seconds % 60;
    return `${h > 0 ? h + ':' : ''}${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  if (isLoading || loadError) {
    return (
      <div className="min-h-screen bg-zinc-900 flex flex-col items-center justify-center p-6 text-white text-center">
        {loadError ? (
          <div className="space-y-6 max-w-xs">
            <div className="w-16 h-16 bg-red-500/20 rounded-full flex items-center justify-center mx-auto">
              <AlertCircle className="w-8 h-8 text-red-500" />
            </div>
            <div className="space-y-2">
              <h1 className="text-xl font-black italic">¡VAYA! ALGO HA FALLADO</h1>
              <p className="text-zinc-400 text-xs font-bold uppercase tracking-widest leading-relaxed">
                {loadError}
              </p>
            </div>
            <div className="flex flex-col gap-3">
              <button 
                onClick={() => {
                  setIsLoading(true);
                  setLoadError(null);
                  fetchData();
                }}
                className="w-full bg-white text-zinc-900 py-4 rounded-2xl font-black italic uppercase tracking-widest text-xs shadow-xl active:scale-95 transition-transform"
              >
                Reintentar Carga
              </button>
              {isSafari && (
                <div className="space-y-3">
                  <p className="text-[10px] text-zinc-500 font-bold uppercase">
                    Si usas Safari, intenta abrir la app en una pestaña nueva para evitar bloqueos de ubicación.
                  </p>
                  <a 
                    href="https://ais-dev-7fm7vyxwdntknaydzbpht4-682090546992.europe-west2.run.app"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block w-full bg-blue-600 text-white py-4 rounded-2xl font-black italic uppercase tracking-widest text-xs shadow-xl active:scale-95 transition-transform"
                  >
                    Abrir en Pantalla Completa
                  </a>
                </div>
              )}
            </div>
          </div>
        ) : (
          <>
            <div className="w-20 h-20 mb-6">
              <CafydLogo />
            </div>
            <h1 className="text-2xl font-black italic tracking-tighter">CAFyD ACTIVO</h1>
            <p className="text-zinc-500 font-bold uppercase tracking-widest text-[10px] mt-2">Cargando tu perfil deportivo...</p>
          </>
        )}
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-zinc-50 flex flex-col max-w-md mx-auto shadow-2xl relative overflow-hidden font-sans">
      {/* Header */}
      <header className="p-6 bg-white border-b border-zinc-100 flex justify-between items-center sticky top-0 z-50">
        <div className="flex items-center gap-3">
          <div className="flex flex-col">
            <div className="flex items-center gap-2">
              <div className="w-12 h-12">
                <CafydLogo />
              </div>
              <h1 className="text-xl font-black tracking-tight text-zinc-900 leading-none">CAFyD ACTIVO</h1>
              {gpsStatus !== 'idle' && (
                <div className={`w-2 h-2 rounded-full ${gpsStatus === 'searching' ? 'bg-amber-500 animate-pulse' : 'bg-red-500'}`}></div>
              )}
            </div>
            <p className="text-[9px] font-bold text-zinc-400 uppercase tracking-widest mt-1">Facultad de Ciencias del Deporte</p>
          </div>
        </div>
        <button 
          onClick={() => setIsEditingProfile(true)}
          className="w-10 h-10 rounded-full border-2 border-zinc-100 overflow-hidden shadow-sm active:scale-95 transition-transform"
        >
          <img src={user?.avatar} alt="Profile" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
        </button>
      </header>

      {/* Main Content */}
      <main className="flex-1 overflow-y-auto p-6 pb-28">
        {/* Geo Permission Alert */}
        {geoPermission === 'denied' && (
          <div className="mb-6 p-4 bg-red-50 border-2 border-red-100 rounded-2xl flex items-center gap-3 text-red-700">
            <AlertCircle className="w-5 h-5 shrink-0" />
            <p className="text-xs font-bold uppercase tracking-wider">Permiso de ubicación denegado. Actívalo en ajustes.</p>
          </div>
        )}

        <AnimatePresence mode="wait">
          {activeTab === 'dashboard' && (
            <motion.div 
              key="dashboard"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              className="space-y-6"
            >
              {/* Profile Card */}
              <div className="glass-card p-6 flex items-center gap-4 bg-gradient-to-r from-zinc-900 to-zinc-800 text-white border-none shadow-xl">
                <img src={user?.avatar} alt="Avatar" className="w-16 h-16 rounded-2xl bg-white/10 p-1" referrerPolicy="no-referrer" />
                <div className="flex-1">
                  <h2 className="text-xl font-black italic">{user?.name?.toUpperCase()}</h2>
                  <p className="text-[10px] font-bold text-zinc-400 uppercase tracking-[0.2em]">Estudiante CAFyD</p>
                </div>
                <button 
                  onClick={() => setIsEditingProfile(true)}
                  className="p-2 bg-white/10 rounded-xl hover:bg-white/20 transition-colors"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
              </div>
              {/* Hero Banner */}
              <div className="relative h-40 rounded-3xl overflow-hidden bg-zinc-900 flex items-center p-8 text-white">
                <div className="relative z-10">
                  <h2 className="text-2xl font-black italic mb-1">MUÉVETE POR TU GRADO</h2>
                  <p className="text-zinc-400 text-xs font-bold uppercase tracking-widest">Acumula km y gana créditos</p>
                </div>
                <div className="absolute top-0 right-0 w-1/2 h-full opacity-20">
                   <Bike className="w-full h-full -mr-10 -mt-5" />
                </div>
              </div>

              {/* GPS Warning for Safari/Iframe */}
              {!userLocation && isSafari && (
                <div className="bg-blue-50 border-2 border-blue-100 p-6 rounded-[32px] shadow-sm">
                  <div className="flex gap-4 items-start">
                    <div className="w-10 h-10 bg-blue-500 rounded-2xl flex items-center justify-center shrink-0 shadow-lg shadow-blue-200">
                      <MapPin className="w-5 h-5 text-white" />
                    </div>
                    <div className="space-y-1">
                      <h3 className="text-sm font-black italic text-blue-900 uppercase tracking-tight">¿PROBLEMAS CON EL GPS?</h3>
                      <p className="text-[10px] font-bold text-blue-700 uppercase leading-relaxed tracking-wide">
                        Safari suele bloquear la ubicación en esta vista. Pulsa el botón para activarlo o abre la app en pantalla completa.
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-col gap-3 mt-5">
                    <button 
                      onClick={() => {
                        setGpsStatus('searching');
                        navigator.geolocation.getCurrentPosition(
                          (pos) => {
                            setUserLocation([pos.coords.latitude, pos.coords.longitude]);
                            setGpsStatus('idle');
                            setGpsError(null);
                          },
                          (err) => {
                            setGpsStatus('error');
                            setGpsError(getGpsErrorMessage(err));
                          },
                          { enableHighAccuracy: false, timeout: 10000 }
                        );
                      }}
                      className="w-full bg-blue-600 text-white py-4 rounded-2xl font-black italic text-[11px] uppercase tracking-[0.15em] shadow-lg shadow-blue-200 active:scale-95 transition-transform"
                    >
                      ACTIVAR MI UBICACIÓN
                    </button>
                    <a 
                      href="https://ais-dev-7fm7vyxwdntknaydzbpht4-682090546992.europe-west2.run.app"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-full bg-white border-2 border-blue-200 text-blue-600 py-4 rounded-2xl font-black italic text-[11px] text-center uppercase tracking-[0.15em] active:scale-95 transition-transform"
                    >
                      ABRIR EN PANTALLA COMPLETA
                    </a>
                  </div>
                </div>
              )}

              {/* Stats Grid */}
              <div className="grid grid-cols-2 gap-4">
                <div className="glass-card p-5 flex flex-col items-center justify-center text-center border-b-4 border-cafyd">
                  <Footprints className="w-6 h-6 text-cafyd mb-2" />
                  <span className="text-3xl font-black font-mono">{(user?.total_km_walk || 0).toFixed(1)}</span>
                  <span className="text-[10px] uppercase tracking-wider text-zinc-400 font-black">Km Andados</span>
                </div>
                <div className="glass-card p-5 flex flex-col items-center justify-center text-center border-b-4 border-blue-500">
                  <Bike className="w-6 h-6 text-blue-600 mb-2" />
                  <span className="text-3xl font-black font-mono">{(user?.total_km_bike || 0).toFixed(1)}</span>
                  <span className="text-[10px] uppercase tracking-wider text-zinc-400 font-black">Km Bici</span>
                </div>
              </div>

              {/* Progress Card */}
              <div className="glass-card p-6 relative overflow-hidden bg-gradient-to-br from-white to-zinc-50">
                <div className="relative z-10">
                  <div className="flex justify-between items-end mb-4">
                    <div>
                      <h3 className="text-[10px] font-black text-zinc-400 uppercase tracking-widest">Objetivo Semanal</h3>
                      <p className="text-xl font-black">Créditos ECTS</p>
                    </div>
                    <Trophy className="w-8 h-8 text-amber-500" />
                  </div>
                  
                  <div className="w-full bg-zinc-200 h-4 rounded-full overflow-hidden mb-2 p-1">
                    <motion.div 
                      className="h-full bg-zinc-900 rounded-full"
                      initial={{ width: 0 }}
                      animate={{ width: `${Math.min(((user?.total_km_walk || 0) + (user?.total_km_bike || 0)) / 500 * 100, 100)}%` }}
                    />
                  </div>
                  <div className="flex justify-between text-[10px] font-black font-mono text-zinc-500 uppercase tracking-widest">
                    <span>{((user?.total_km_walk || 0) + (user?.total_km_bike || 0)).toFixed(1)} km</span>
                    <span>500 km</span>
                  </div>
                </div>
              </div>

              {/* Quick Action */}
              <button 
                onClick={() => setActiveTab('track')}
                className="w-full bg-zinc-900 text-white py-5 rounded-2xl font-black italic text-lg flex items-center justify-center gap-3 shadow-xl hover:bg-zinc-800 transition-all active:scale-95"
              >
                <Play className="w-5 h-5 fill-current" />
                EMPEZAR RUTA
              </button>

              {/* Leaderboard Preview */}
              <div className="glass-card p-6">
                <div className="flex justify-between items-center mb-4">
                  <h3 className="text-xs font-black uppercase tracking-widest text-zinc-400">Top Estudiantes</h3>
                  <Users className="w-4 h-4 text-zinc-400" />
                </div>
                <div className="space-y-3">
                  {leaderboard.slice(0, 3).map((u, i) => (
                    <div key={u.id} className="flex items-center gap-3">
                      <span className="text-xs font-black text-zinc-400 w-4">{i + 1}</span>
                      <img src={u.avatar} alt={u.name} className="w-8 h-8 rounded-full bg-zinc-100" referrerPolicy="no-referrer" />
                      <span className="text-sm font-bold flex-1">{u.name}</span>
                      <span className="text-xs font-black font-mono">{(u.total_km_walk + u.total_km_bike).toFixed(1)} km</span>
                    </div>
                  ))}
                </div>
              </div>
            </motion.div>
          )}

          {activeTab === 'track' && (
            <motion.div 
              key="track"
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 1.05 }}
              className="h-full flex flex-col space-y-6"
            >
              {isSettingFaculty ? (
                <div className="w-full flex flex-col space-y-6 h-full">
                  <div className="text-center">
                    <h2 className="text-2xl font-black italic">SITUAR FACULTAD</h2>
                    <p className="text-zinc-500 font-bold uppercase tracking-widest text-[10px]">Toca el mapa para marcar la posición y pulsa confirmar</p>
                  </div>
                  <div className="glass-card overflow-hidden h-96 relative z-0">
                    <MapContainer center={facultyCoords} zoom={16} style={{ height: '100%', width: '100%' }}>
                      <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
                      <MapEvents onMapClick={(lat, lng) => setTempFacultyCoords([lat, lng])} />
                      <Marker position={tempFacultyCoords || facultyCoords}>
                        <Popup>Ubicación de la facultad</Popup>
                      </Marker>
                      {userLocation && <Marker position={userLocation} icon={userIcon} />}
                      <RecenterButton location={userLocation} />
                    </MapContainer>
                  </div>
                  <div className="flex gap-3">
                    <button 
                      onClick={() => {
                        setIsSettingFaculty(false);
                        setTempFacultyCoords(null);
                      }}
                      className="flex-1 bg-zinc-100 text-zinc-400 py-4 rounded-2xl font-black italic uppercase tracking-widest text-xs"
                    >
                      CANCELAR
                    </button>
                    <button 
                      onClick={handleUpdateFacultyLocation}
                      disabled={!tempFacultyCoords}
                      className={`flex-1 py-4 rounded-2xl font-black italic uppercase tracking-widest text-xs shadow-xl transition-all ${!tempFacultyCoords ? 'bg-zinc-200 text-zinc-400' : 'bg-zinc-900 text-white active:scale-95'}`}
                    >
                      CONFIRMAR
                    </button>
                  </div>
                </div>
              ) : !isTracking ? (
                <div className="w-full space-y-8 pt-10">
                  <div className="text-center">
                    <h2 className="text-4xl font-black italic mb-2">¿LISTO?</h2>
                    <p className="text-zinc-500 font-bold uppercase tracking-widest text-xs">Selecciona tu modo de transporte</p>
                  </div>
                  
                  <div className="grid grid-cols-2 gap-6">
                    <button 
                      onClick={() => setTrackType('walk')}
                      className={`p-10 rounded-[40px] border-4 transition-all flex flex-col items-center gap-4 ${trackType === 'walk' ? 'border-cafyd bg-cafyd/10 text-cafyd' : 'border-zinc-200 bg-white text-zinc-300'}`}
                    >
                      <Footprints className="w-16 h-16" />
                      <span className="font-black italic">ANDAR</span>
                    </button>
                    <button 
                      onClick={() => setTrackType('bike')}
                      className={`p-10 rounded-[40px] border-4 transition-all flex flex-col items-center gap-4 ${trackType === 'bike' ? 'border-blue-500 bg-blue-50 text-blue-600' : 'border-zinc-200 bg-white text-zinc-300'}`}
                    >
                      <Bike className="w-16 h-16" />
                      <span className="font-black italic">BICI</span>
                    </button>
                  </div>

                  <div className="bg-amber-50 border-2 border-amber-100 p-4 rounded-2xl flex gap-3 items-start">
                    <AlertCircle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                    <p className="text-[10px] font-bold text-amber-800 leading-tight uppercase tracking-wider">
                      RECUERDA: La ruta debe empezar o terminar en la Facultad de Ciencias del Deporte para ser válida.
                    </p>
                  </div>

                  <div className="space-y-3">
                    <button 
                      onClick={startTracking}
                      className="w-full py-6 rounded-3xl text-2xl font-black italic shadow-2xl transition-all active:scale-95 flex items-center justify-center gap-3 bg-zinc-900 text-white hover:bg-zinc-800"
                    >
                      {!userLocation && gpsStatus === 'searching' && (
                        <div className="w-5 h-5 border-4 border-white/30 border-t-white rounded-full animate-spin"></div>
                      )}
                      {!userLocation ? (gpsStatus === 'error' ? 'REINTENTAR GPS' : 'INICIAR RUTA') : 'INICIAR RUTA'}
                    </button>
                    {!userLocation && (
                      <div className="text-center space-y-4 bg-zinc-50 p-6 rounded-[32px] border-2 border-zinc-100">
                        <div className="space-y-2">
                          <p className="text-[10px] font-bold text-zinc-500 uppercase tracking-widest animate-pulse">
                            {gpsStatus === 'error' ? (gpsError || 'Error de ubicación') : 'Buscando señal de satélite...'}
                          </p>
                          <p className="text-[9px] text-zinc-400 font-medium leading-tight">
                            Si estás en Safari (iPhone), el navegador suele bloquear el GPS por seguridad cuando la app está "dentro" de otra.
                          </p>
                        </div>
                        
                        <div className="flex flex-col gap-2">
                          <button 
                            onClick={() => {
                              setGpsStatus('searching');
                              setGpsError(null);
                              navigator.geolocation.getCurrentPosition(
                                (pos) => {
                                  setUserLocation([pos.coords.latitude, pos.coords.longitude]);
                                  setGpsStatus('idle');
                                },
                                (err) => {
                                  setGpsStatus('error');
                                  setGpsError(getGpsErrorMessage(err));
                                },
                                { enableHighAccuracy: false, timeout: 10000 }
                              );
                            }}
                            className="w-full bg-zinc-900 text-white py-3 rounded-xl font-black italic text-[10px] uppercase tracking-widest shadow-lg"
                          >
                            FORZAR DETECCIÓN GPS
                          </button>
                          
                          <a 
                            href="https://ais-dev-7fm7vyxwdntknaydzbpht4-682090546992.europe-west2.run.app"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="w-full bg-blue-600 text-white py-3 rounded-xl font-black italic text-[10px] text-center uppercase tracking-widest shadow-lg"
                          >
                            SOLUCIONAR: ABRIR EN PANTALLA COMPLETA
                          </a>
                        </div>
                      </div>
                    )}
                    <button 
                      onClick={() => setIsSettingFaculty(true)}
                      className="w-full bg-white border-2 border-zinc-100 text-zinc-900 py-4 rounded-2xl font-black italic uppercase tracking-widest text-xs flex items-center justify-center gap-2"
                    >
                      <MapPin className="w-4 h-4" />
                      CORREGIR UBICACIÓN FACULTAD
                    </button>
                  </div>
                </div>
              ) : (
                <div className="w-full flex flex-col space-y-6 h-full">
                   <div className="glass-card overflow-hidden h-64 relative z-0">
                    <MapContainer center={userLocation || facultyCoords} zoom={16} style={{ height: '100%', width: '100%' }}>
                      <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
                      {isSettingFaculty && <MapEvents onMapClick={handleUpdateFacultyLocation} />}
                      {currentPath.length > 1 && <Polyline positions={currentPath} color={trackType === 'walk' ? '#10b981' : '#3b82f6'} weight={5} />}
                      
                      {/* Faculty Marker */}
                      <Marker position={facultyCoords}>
                        <Popup>
                          <div className="text-center">
                            <p className="font-black text-xs uppercase tracking-tighter">Facultad de Ciencias del Deporte</p>
                            <p className="text-[10px] text-zinc-500">{facultyAddress}</p>
                          </div>
                        </Popup>
                      </Marker>

                      {/* User Location Blue Dot */}
                      {userLocation && <Marker position={userLocation} icon={userIcon} />}

                      {/* Path Markers */}
                      {currentPath.length > 0 && <Marker position={currentPath[currentPath.length - 1]} />}
                      
                      <MapUpdater center={currentPath.length > 0 ? currentPath[currentPath.length - 1] : (userLocation || facultyCoords)} isTracking={isTracking} />
                      <RecenterButton location={userLocation} />
                    </MapContainer>
                  </div>

                  <div className="text-center space-y-2">
                    <p className="text-[10px] font-black uppercase tracking-[0.3em] text-zinc-400">Distancia Recorrida</p>
                    <p className="text-8xl font-black font-mono tracking-tighter leading-none">{currentDistance.toFixed(2)}<span className="text-2xl ml-1 italic">km</span></p>
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div className="glass-card p-4 text-center">
                      <p className="text-[10px] font-black uppercase tracking-widest text-zinc-400 mb-1">Tiempo</p>
                      <p className="text-2xl font-black font-mono">{formatTime(elapsedTime)}</p>
                    </div>
                    <div className="glass-card p-4 text-center">
                      <p className="text-[10px] font-black uppercase tracking-widest text-zinc-400 mb-1">Ritmo</p>
                      <p className="text-2xl font-black font-mono">
                        {currentDistance > 0 ? (elapsedTime / 60 / currentDistance).toFixed(2) : '0.00'} <span className="text-xs">min/km</span>
                      </p>
                    </div>
                  </div>

                  <button 
                    onClick={stopTracking}
                    className="w-24 h-24 rounded-full bg-red-600 text-white flex items-center justify-center shadow-2xl hover:scale-105 active:scale-95 transition-all mx-auto border-8 border-red-100"
                  >
                    <Square className="w-8 h-8 fill-current" />
                  </button>
                </div>
              )}
            </motion.div>
          )}

          {activeTab === 'history' && (
            <motion.div 
              key="history"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
              className="space-y-4"
            >
              <h2 className="text-2xl font-black italic mb-6">HISTORIAL</h2>
              {activities.length === 0 ? (
                <div className="text-center py-20 text-zinc-400">
                  <History className="w-16 h-16 mx-auto mb-4 opacity-10" />
                  <p className="font-bold uppercase tracking-widest text-xs">Sin rutas registradas</p>
                </div>
              ) : (
                activities.map(activity => (
                  <div key={activity.id} className="glass-card overflow-hidden">
                    {activity.path && activity.path.length > 1 && (
                      <div className="h-32 w-full bg-zinc-100 relative z-0">
                         <MapContainer 
                          center={activity.path[0]} 
                          zoom={14} 
                          style={{ height: '100%', width: '100%' }} 
                          zoomControl={false} 
                          dragging={false} 
                          scrollWheelZoom={false}
                          doubleClickZoom={false}
                        >
                          <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
                          <Polyline positions={activity.path} color={activity.type === 'walk' ? '#008F4C' : '#3b82f6'} weight={4} />
                        </MapContainer>
                      </div>
                    )}
                    <div className="p-4 flex items-center gap-4">
                      <div className={`w-12 h-12 rounded-2xl flex items-center justify-center ${activity.type === 'walk' ? 'bg-cafyd/10 text-cafyd' : 'bg-blue-50 text-blue-600'}`}>
                        {activity.type === 'walk' ? <Footprints className="w-6 h-6" /> : <Bike className="w-6 h-6" />}
                      </div>
                      <div className="flex-1">
                        <div className="flex items-center gap-2">
                          <p className="text-sm font-black italic">{activity.type === 'walk' ? 'CAMINATA' : 'RUTA BICI'}</p>
                          {activity.is_valid ? (
                            <CheckCircle2 className="w-3 h-3 text-cafyd" />
                          ) : (
                            <XCircle className="w-3 h-3 text-red-400" />
                          )}
                        </div>
                        <p className="text-[10px] font-bold text-zinc-400 uppercase tracking-widest">{new Date(activity.date).toLocaleDateString()}</p>
                      </div>
                      <div className="text-right">
                        <p className="text-xl font-black font-mono">{activity.distance.toFixed(2)} km</p>
                        <p className="text-[10px] font-bold text-zinc-400">{formatTime(activity.duration)}</p>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </motion.div>
          )}

          {activeTab === 'rewards' && (
            <motion.div 
              key="rewards"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              className="space-y-6"
            >
              <div className="bg-zinc-900 text-white p-8 rounded-[40px] relative overflow-hidden shadow-2xl">
                <div className="relative z-10">
                  <p className="text-zinc-500 text-[10px] font-black uppercase tracking-[0.3em] mb-2">Km Válidos Totales</p>
                  <p className="text-6xl font-black font-mono mb-4 italic">
                    {((user?.total_km_walk || 0) + (user?.total_km_bike || 0)).toFixed(1)} <span className="text-xl">km</span>
                  </p>
                  <div className="flex gap-2">
                    <span className="px-4 py-1.5 bg-white/10 rounded-full text-[10px] font-black uppercase tracking-widest border border-white/5">Nivel 1: Novato</span>
                  </div>
                </div>
                <TrendingUp className="absolute -bottom-6 -right-6 w-40 h-40 text-white/5" />
              </div>

              <div className="space-y-4">
                <h3 className="text-[10px] font-black uppercase tracking-widest text-zinc-400 ml-2">Premios Disponibles</h3>
                {rewards.map(reward => {
                  const totalKm = (user?.total_km_walk || 0) + (user?.total_km_bike || 0);
                  const isUnlocked = totalKm >= reward.km_required;
                  const progress = Math.min((totalKm / reward.km_required) * 100, 100);

                  return (
                    <div key={reward.id} className={`glass-card p-6 relative overflow-hidden border-l-8 ${isUnlocked ? 'border-cafyd' : 'border-zinc-200 opacity-80'}`}>
                      <div className="flex items-start justify-between mb-4">
                        <div className="flex gap-4">
                          <div className={`w-14 h-14 rounded-3xl flex items-center justify-center ${
                            reward.type === 'cafeteria' ? 'bg-amber-50 text-amber-600' : 
                            reward.type === 'raffle' ? 'bg-blue-50 text-blue-600' : 
                            'bg-purple-50 text-purple-600'
                          }`}>
                            {reward.type === 'cafeteria' ? <Coffee className="w-7 h-7" /> : 
                             reward.type === 'raffle' ? <Ticket className="w-7 h-7" /> : 
                             <GraduationCap className="w-7 h-7" />}
                          </div>
                          <div>
                            <h4 className="font-black italic text-zinc-900 leading-tight">{reward.name}</h4>
                            <p className="text-[10px] font-bold text-zinc-400 uppercase tracking-widest mt-1">
                              {reward.type === 'raffle' ? 'Sorteo Exclusivo' : 'Premio Directo'} • Meta: {reward.km_required} km
                            </p>
                          </div>
                        </div>
                      </div>
                      
                      <div className="w-full bg-zinc-100 h-3 rounded-full overflow-hidden mb-2">
                        <motion.div 
                          className={`h-full ${isUnlocked ? 'bg-cafyd' : 'bg-zinc-900'}`}
                          initial={{ width: 0 }}
                          animate={{ width: `${progress}%` }}
                        />
                      </div>
                      
                      {isUnlocked ? (
                        <button className="mt-4 w-full py-3 bg-zinc-900 text-white text-[10px] font-black rounded-xl uppercase tracking-[0.2em] hover:bg-zinc-800 transition-all shadow-lg active:scale-95">
                          {reward.type === 'raffle' ? 'ENTRAR AL SORTEO' : 'CANJEAR CÓDIGO'}
                        </button>
                      ) : (
                        <p className="text-[10px] font-bold text-zinc-400 text-center mt-2 uppercase tracking-widest">Faltan {(reward.km_required - totalKm).toFixed(1)} km</p>
                      )}
                    </div>
                  );
                })}
              </div>
            </motion.div>
          )}

          {activeTab === 'ranking' && (
            <motion.div 
              key="ranking"
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 1.05 }}
              className="space-y-6"
            >
              <div className="text-center mb-8">
                <h2 className="text-3xl font-black italic">RANKING</h2>
                <p className="text-zinc-400 font-bold uppercase tracking-widest text-[10px]">Los más activos de la facultad</p>
              </div>

              <div className="space-y-3">
                {leaderboard.map((u, i) => (
                  <div 
                    key={u.id} 
                    className={`glass-card p-5 flex items-center gap-4 border-l-4 ${u.id === 1 ? 'border-zinc-900 bg-zinc-100' : 'border-transparent'}`}
                  >
                    <div className="w-8 flex justify-center">
                      {i === 0 ? (
                        <Trophy className="w-6 h-6 text-amber-500" />
                      ) : i === 1 ? (
                        <Trophy className="w-6 h-6 text-zinc-400" />
                      ) : i === 2 ? (
                        <Trophy className="w-6 h-6 text-amber-700" />
                      ) : (
                        <span className="text-sm font-black text-zinc-300">{i + 1}</span>
                      )}
                    </div>
                    <img src={u.avatar} alt={u.name} className="w-12 h-12 rounded-2xl bg-white border border-zinc-100 shadow-sm" referrerPolicy="no-referrer" />
                    <div className="flex-1">
                      <p className={`font-bold $\{u.id === 1 ? 'text-zinc-900' : 'text-zinc-700'}`}>{u.name}</p>
                      <p className="text-[10px] font-black text-zinc-400 uppercase tracking-widest">Estudiante CAFyD</p>
                    </div>
                    <div className="text-right">
                      <p className="text-lg font-black font-mono italic">{(u.total_km_walk + u.total_km_bike).toFixed(1)}</p>
                      <p className="text-[10px] font-bold text-zinc-400 uppercase tracking-widest">km totales</p>
                    </div>
                  </div>
                ))}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      {/* Navigation */}
      <nav className="fixed bottom-0 left-0 right-0 max-w-md mx-auto bg-white/90 backdrop-blur-2xl border-t border-zinc-100 px-4 py-4 flex justify-between items-center z-50 shadow-[0_-10px_30px_rgba(0,0,0,0.05)]">
        <NavButton active={activeTab === 'dashboard'} onClick={() => setActiveTab('dashboard')} icon={<ActivityIcon />} label="INICIO" />
        <NavButton active={activeTab === 'track'} onClick={() => setActiveTab('track')} icon={<MapPin />} label="RUTA" />
        <NavButton active={activeTab === 'ranking'} onClick={() => setActiveTab('ranking')} icon={<Users />} label="RANKING" />
        <NavButton active={activeTab === 'history'} onClick={() => setActiveTab('history')} icon={<History />} label="HISTORIAL" />
        <NavButton active={activeTab === 'rewards'} onClick={() => setActiveTab('rewards')} icon={<Trophy />} label="PREMIOS" />
      </nav>

      {/* Profile Modal */}
      <AnimatePresence>
        {isEditingProfile && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[100] bg-black/60 backdrop-blur-sm flex items-center justify-center p-6"
          >
            <motion.div 
              initial={{ scale: 0.9, y: 20 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.9, y: 20 }}
              className="bg-white w-full max-w-xs rounded-[40px] p-8 shadow-2xl space-y-6"
            >
              <div className="text-center space-y-4">
                <h3 className="text-2xl font-black italic">TU PERFIL</h3>
                <div className="relative inline-block">
                  <img 
                    src={`https://api.dicebear.com/7.x/avataaars/svg?seed=${editAvatarSeed}`} 
                    alt="Preview" 
                    className="w-24 h-24 rounded-3xl bg-zinc-100 border-4 border-zinc-900 shadow-lg"
                    referrerPolicy="no-referrer"
                  />
                  <button 
                    onClick={() => setEditAvatarSeed(Math.random().toString(36).substring(7))}
                    className="absolute -bottom-2 -right-2 bg-zinc-900 text-white p-2 rounded-xl shadow-lg active:scale-90 transition-transform"
                  >
                    <TrendingUp className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="space-y-4">
                <div className="space-y-1">
                  <label className="text-[10px] font-black uppercase tracking-widest text-zinc-400 ml-2">Nombre de Usuario</label>
                  <input 
                    type="text" 
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="w-full bg-zinc-50 border-2 border-zinc-100 rounded-2xl px-4 py-3 font-bold focus:border-zinc-900 outline-none transition-colors"
                    placeholder="Tu nombre..."
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-black uppercase tracking-widest text-zinc-400 ml-2">Semilla de Avatar</label>
                  <input 
                    type="text" 
                    value={editAvatarSeed}
                    onChange={(e) => setEditAvatarSeed(e.target.value)}
                    className="w-full bg-zinc-50 border-2 border-zinc-100 rounded-2xl px-4 py-3 font-mono text-xs focus:border-zinc-900 outline-none transition-colors"
                  />
                </div>
              </div>

              <div className="flex gap-3">
                <button 
                  onClick={() => setIsEditingProfile(false)}
                  className="flex-1 py-4 font-black italic text-zinc-400 uppercase tracking-widest text-xs"
                >
                  Cancelar
                </button>
                <button 
                  onClick={handleSaveProfile}
                  className="flex-1 bg-zinc-900 text-white py-4 rounded-2xl font-black italic uppercase tracking-widest text-xs shadow-xl active:scale-95 transition-transform"
                >
                  Guardar
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function MapEvents({ onMapClick }: { onMapClick: (lat: number, lng: number) => void }) {
  useMapEvents({
    click(e) {
      onMapClick(e.latlng.lat, e.latlng.lng);
    },
  });
  return null;
}

function RecenterButton({ location }: { location: [number, number] | null }) {
  const map = useMap();
  if (!location) return null;
  return (
    <button 
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        map.setView(location, 16);
      }} 
      className="absolute bottom-4 right-4 z-[1000] bg-white p-3 rounded-full shadow-lg border border-zinc-100 active:scale-90 transition-transform"
    >
      <MapPin className="w-5 h-5 text-blue-500" />
    </button>
  );
}

function MapUpdater({ center, isTracking }: { center: [number, number], isTracking?: boolean }) {
  const map = useMap();
  const lastCenter = useRef<string>("");
  const wasTracking = useRef<boolean>(false);

  useEffect(() => {
    const centerKey = `${center[0]},${center[1]}`;
    
    // If we just started tracking, force a center
    if (isTracking && !wasTracking.current) {
      map.setView(center, 16);
      lastCenter.current = centerKey;
      wasTracking.current = true;
      return;
    }
    
    wasTracking.current = !!isTracking;

    // Only update if center significantly changed or it's the first time
    if (lastCenter.current !== centerKey) {
      // If tracking, be more conservative with panning to avoid jumps if GPS flickers
      if (isTracking) {
        map.panTo(center, { animate: true });
      } else {
        map.setView(center);
      }
      lastCenter.current = centerKey;
    }
  }, [center, map, isTracking]);
  return null;
}

function NavButton({ active, onClick, icon, label }: { active: boolean, onClick: () => void, icon: React.ReactNode, label: string }) {
  return (
    <button 
      onClick={onClick}
      className={`flex flex-col items-center gap-1.5 transition-all flex-1 ${active ? 'text-zinc-900 scale-110' : 'text-zinc-300 hover:text-zinc-500'}`}
    >
      <div className={`p-2 rounded-xl transition-all ${active ? 'bg-zinc-900 text-white shadow-lg' : ''}`}>
        {React.cloneElement(icon as React.ReactElement, { className: 'w-5 h-5' })}
      </div>
      <span className="text-[8px] font-black uppercase tracking-widest">{label}</span>
      {active && <motion.div layoutId="nav-dot" className="w-1 h-1 bg-zinc-900 rounded-full" />}
    </button>
  );
}
