import { AlertCircle, CloudRain, CloudSun, Compass, Droplets, Loader2, MapPin, Wind } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { DatasetIntegrationBanner } from "../../components/DatasetIntegrationBanner";
import { PageHeader } from "../../components/PageHeader";
import { useAuth } from "../../context/AuthContext";
import {
  findDistrictGeo,
  getAllDistrictOptions,
  type DistrictGeoInfo,
} from "../../data/indiaLocations";

interface ForecastData {
  currentTemp: number;
  humidity: number;
  windSpeed: number;
  rainProb: number;
  days: Array<{
    date: string;
    maxTemp: number;
    minTemp: number;
    precipMm: number;
    precipProb: number;
  }>;
}

export function SmartWeatherPage() {
  const { user } = useAuth();
  const allDistricts = useMemo(() => getAllDistrictOptions(), []);

  const [selected, setSelected] = useState<DistrictGeoInfo>(() =>
    findDistrictGeo(user?.state, user?.district)
  );
  const [gpsActive, setGpsActive] = useState(false);
  const [weather, setWeather] = useState<ForecastData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (user?.state || user?.district) {
      setSelected(findDistrictGeo(user.state, user.district));
      setGpsActive(false);
    }
  }, [user?.state, user?.district]);

  const loadWeather = async (lat: number, lon: number) => {
    setLoading(true);
    setError(null);
    try {
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,relative_humidity_2m,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max&timezone=auto`;
      const res = await fetch(url);
      if (!res.ok) throw new Error("Unable to fetch live meteorological data.");
      const data = await res.json();
      const days = (data.daily?.time || []).slice(0, 7).map((date: string, i: number) => ({
        date,
        maxTemp: data.daily.temperature_2m_max[i],
        minTemp: data.daily.temperature_2m_min[i],
        precipMm: data.daily.precipitation_sum[i],
        precipProb: data.daily.precipitation_probability_max[i] ?? 0,
      }));
      setWeather({
        currentTemp: data.current?.temperature_2m ?? 0,
        humidity: data.current?.relative_humidity_2m ?? 0,
        windSpeed: data.current?.wind_speed_10m ?? 0,
        rainProb: days[0]?.precipProb ?? 0,
        days,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load forecast.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadWeather(selected.lat, selected.lon);
  }, [selected.lat, selected.lon]);

  const handleUseMyLocation = () => {
    if (!navigator.geolocation) {
      setError("Geolocation is not supported on this device.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGpsActive(true);
        setSelected({
          ...selected,
          name: "My Current Farm Location",
          state: user?.state || "GPS",
          lat: Number(pos.coords.latitude.toFixed(4)),
          lon: Number(pos.coords.longitude.toFixed(4)),
        });
      },
      () => {
        setError("Location permission denied. Please choose a district from the list.");
      }
    );
  };

  const sprayAdvice = weather
    ? weather.windSpeed > 18 || weather.rainProb > 60
      ? "Hold foliar spraying today — high wind or rain risk may wash off inputs."
      : "Suitable spray window between 6:30 AM and 10:00 AM with calm wind."
    : "";

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8">
      <PageHeader
        title="Smart Weather"
        subtitle="Check live temperature, humidity, rainfall probability, agro-climatic zone context, and safe field spray windows."
      />

      <div className="rounded-2xl border border-[#DCE8DC] bg-white p-5 mb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex-1 space-y-1.5">
          <label htmlFor="district-select" className="block text-xs font-semibold text-[#4B5E50]">
            Agricultural District {user?.district ? `(Defaulted to your profile: ${user.district}, ${user.state})` : ""}
          </label>
          <select
            id="district-select"
            value={gpsActive ? "__gps__" : `${selected.state}::${selected.name}`}
            onChange={(e) => {
              const val = e.target.value;
              if (val === "__gps__") return;
              const [st, dist] = val.split("::");
              setGpsActive(false);
              setSelected(findDistrictGeo(st, dist));
            }}
            className="w-full sm:max-w-sm px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm font-medium bg-white min-h-[44px]"
          >
            {allDistricts.map((d) => (
              <option key={`${d.state}-${d.name}`} value={`${d.state}::${d.name}`}>
                {d.name}, {d.state}
              </option>
            ))}
            {gpsActive && <option value="__gps__">My Current Farm Location (GPS)</option>}
          </select>

          {!gpsActive && (
            <p className="text-xs text-[#4B5E50] flex items-center gap-1.5">
              <Compass className="w-3.5 h-3.5 text-[#16A34A]" />
              <span>
                {selected.agroClimaticZone} · Typical annual rainfall: ~{selected.typicalAnnualRainfallMm} mm
              </span>
            </p>
          )}
        </div>

        <button
          type="button"
          onClick={handleUseMyLocation}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-[#CBD8CB] hover:bg-[#EFF7F0] text-[#14532D] text-sm font-semibold min-h-[44px]"
        >
          <MapPin className="w-4 h-4 text-[#16A34A]" />
          <span>Use GPS Location</span>
        </button>
      </div>

      {error && (
        <div className="mb-6 flex items-center gap-2 rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-4 text-sm text-[#991B1B]">
          <AlertCircle className="w-5 h-5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="rounded-2xl border border-[#DCE8DC] bg-white p-10 flex items-center justify-center gap-2 text-sm text-[#4B5E50]">
          <Loader2 className="w-5 h-5 animate-spin text-[#16A34A]" />
          <span>Loading live weather forecast...</span>
        </div>
      ) : (
        weather && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
              <div className="rounded-2xl border border-[#DCE8DC] bg-white p-5">
                <div className="flex items-center gap-2 text-xs font-medium text-[#4B5E50]">
                  <CloudSun className="w-4 h-4 text-[#16A34A]" />
                  <span>Current Temp</span>
                </div>
                <p className="text-3xl font-display font-bold text-[#0F1F14] mt-2 tabular-nums">
                  {weather.currentTemp}°C
                </p>
              </div>
              <div className="rounded-2xl border border-[#DCE8DC] bg-white p-5">
                <div className="flex items-center gap-2 text-xs font-medium text-[#4B5E50]">
                  <Droplets className="w-4 h-4 text-[#16A34A]" />
                  <span>Humidity</span>
                </div>
                <p className="text-3xl font-display font-bold text-[#0F1F14] mt-2 tabular-nums">
                  {weather.humidity}%
                </p>
              </div>
              <div className="rounded-2xl border border-[#DCE8DC] bg-white p-5">
                <div className="flex items-center gap-2 text-xs font-medium text-[#4B5E50]">
                  <Wind className="w-4 h-4 text-[#16A34A]" />
                  <span>Wind Speed</span>
                </div>
                <p className="text-3xl font-display font-bold text-[#0F1F14] mt-2 tabular-nums">
                  {weather.windSpeed} km/h
                </p>
              </div>
              <div className="rounded-2xl border border-[#DCE8DC] bg-white p-5">
                <div className="flex items-center gap-2 text-xs font-medium text-[#4B5E50]">
                  <CloudRain className="w-4 h-4 text-[#16A34A]" />
                  <span>Rain Chance</span>
                </div>
                <p className="text-3xl font-display font-bold text-[#0F1F14] mt-2 tabular-nums">
                  {weather.rainProb}%
                </p>
              </div>
            </div>

            <div className="rounded-2xl border border-[#DCE8DC] bg-[#F4F9F4] p-5">
              <h2 className="font-display text-base font-semibold text-[#14532D]">
                Field Spraying Advisory
              </h2>
              <p className="text-sm text-[#334438] mt-1">{sprayAdvice}</p>
            </div>

            <div className="rounded-2xl border border-[#DCE8DC] bg-white overflow-hidden">
              <div className="px-5 py-4 border-b border-[#EEF4EE]">
                <h2 className="font-display text-lg font-semibold text-[#0F1F14]">
                  7-Day Farm Forecast — {selected.name}
                </h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-[#F7FAF7] text-[#14532D] text-xs">
                    <tr>
                      <th className="px-5 py-3 font-semibold">Date</th>
                      <th className="px-5 py-3 font-semibold text-right">Min / Max (°C)</th>
                      <th className="px-5 py-3 font-semibold text-right">Rainfall (mm)</th>
                      <th className="px-5 py-3 font-semibold text-right">Rain Probability</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EEF4EE]">
                    {weather.days.map((day) => (
                      <tr key={day.date} className="hover:bg-[#FAFDFA]">
                        <td className="px-5 py-3 font-medium text-[#0F1F14]">{day.date}</td>
                        <td className="px-5 py-3 text-right font-mono tabular-nums text-[#334438]">
                          {day.minTemp}° / {day.maxTemp}°
                        </td>
                        <td className="px-5 py-3 text-right font-mono tabular-nums text-[#334438]">
                          {day.precipMm} mm
                        </td>
                        <td className="px-5 py-3 text-right font-mono tabular-nums text-[#14532D] font-semibold">
                          {day.precipProb}%
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )
      )}

      <DatasetIntegrationBanner moduleName="Smart Weather" />
    </div>
  );
}
