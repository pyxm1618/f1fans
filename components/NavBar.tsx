import React from "react";
import {
  Home,
  Flag,
  BookOpen,
  ChartNoAxesCombined,
  Flame,
  Bath,
} from "lucide-react";
const icons = [Home, Flag, BookOpen, ChartNoAxesCombined, Flame, Bath];
import { Link, useLocation } from "react-router-dom";
import { sportNavigationHref } from "../sport/navigation";
export default function NavBar() {
  const location = useLocation();
  const path = location.pathname;
  return (
    <nav className="site-dock" aria-label="主导航">
      <Link className="site-sign" to="/">
        极速<span>F1</span>
      </Link>
      <div>
        {[
          ["/", "主页"],
          ["/race-center", "观赛中心"],
          ["/archive", "资料"],
          ["/analysis", "分析"],
          ["/phoenix", "凤凰计划"],
          ["/shower-bet", "洗澡赌约"],
        ].map(([p, l], index) => {
          const Icon = icons[index];
          return (
            <Link
              key={p}
              to={sportNavigationHref(p, location)}
              aria-current={
                (p === "/" ? path === "/" : path.startsWith(p))
                  ? "page"
                  : undefined
              }
            >
              <Icon aria-hidden size={15} /> {l}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
