import { Sprout } from "lucide-react";
import { Link } from "react-router-dom";

export function Footer() {
  return (
    <footer className="bg-white border-t border-[#E0EBE0] mt-16">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div>
            <div className="flex items-center gap-2 text-[#14532D] font-display font-bold text-lg">
              <Sprout className="w-5 h-5 text-[#16A34A]" aria-hidden="true" />
              <span>MARUTHAM</span>
            </div>
            <p className="text-sm text-[#4B5E50] mt-1 max-w-md">
              Simple, accessible agricultural intelligence for crop health, soil planning, weather alerts, and farmer support.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-[#374B3C]">
            <Link to="/crop-doctor" className="hover:text-[#14532D] whitespace-nowrap">
              AI Crop Doctor
            </Link>
            <Link to="/weather" className="hover:text-[#14532D] whitespace-nowrap">
              Smart Weather
            </Link>
            <Link to="/schemes" className="hover:text-[#14532D] whitespace-nowrap">
              Schemes
            </Link>
            <Link to="/mandi-prices" className="hover:text-[#14532D] whitespace-nowrap">
              Mandi Prices
            </Link>
            <Link to="/machinery" className="hover:text-[#14532D] whitespace-nowrap">
              Machinery
            </Link>
            <Link to="/crop-insurance" className="hover:text-[#14532D] whitespace-nowrap">
              Insurance
            </Link>
            <Link to="/livestock" className="hover:text-[#14532D] whitespace-nowrap">
              Livestock
            </Link>
            <Link to="/post-harvest" className="hover:text-[#14532D] whitespace-nowrap">
              Storage
            </Link>
            <Link to="/community" className="hover:text-[#14532D] whitespace-nowrap">
              Community
            </Link>
            <Link to="/console/login" className="font-medium text-[#14532D] hover:underline whitespace-nowrap">
              Admin Login
            </Link>
          </div>
        </div>

        <div className="mt-8 pt-6 border-t border-[#EEF4EE] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs text-[#5E7263]">
          <span>© {new Date().getFullYear()} MARUTHAM Smart Agriculture Platform</span>
          <span>Built for farmers across India · Clear guidance, real agricultural data</span>
        </div>
      </div>
    </footer>
  );
}
