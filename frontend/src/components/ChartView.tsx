import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis } from "recharts";
import { useApp } from "../context/AppContext";
import type { ChartData } from "../types";

export function ChartView({ chart }: { chart: ChartData }) {
  const { theme } = useApp();
  const grid = theme === "dark" ? "#27272a" : "#e4e4e7";
  const axis = theme === "dark" ? "#a1a1aa" : "#71717a";
  const color = theme === "dark" ? "#34d399" : "#059669";
  const tooltipStyle = {
    background: theme === "dark" ? "#18181b" : "#ffffff",
    border: `1px solid ${grid}`,
    borderRadius: 8,
    fontSize: 12,
  };
  const tick = { fill: axis, fontSize: 11 };

  return (
    <div className="h-80 w-full">
      <ResponsiveContainer>
        {chart.kind === "scatter" ? (
          <ScatterChart margin={{ top: 10, right: 20, bottom: 30, left: 10 }}>
            <CartesianGrid stroke={grid} strokeDasharray="3 3" />
            <XAxis type="number" dataKey="x" name={chart.x_label} tick={tick} label={{ value: chart.x_label, position: "insideBottom", offset: -18, fill: axis, fontSize: 12 }} />
            <YAxis type="number" dataKey="y" name={chart.y_label} tick={tick} />
            <Tooltip contentStyle={tooltipStyle} cursor={{ strokeDasharray: "3 3" }} />
            <Scatter data={chart.data} fill={color} fillOpacity={0.6} />
          </ScatterChart>
        ) : chart.kind === "line" ? (
          <LineChart data={chart.data} margin={{ top: 10, right: 20, bottom: 30, left: 10 }}>
            <CartesianGrid stroke={grid} strokeDasharray="3 3" />
            <XAxis dataKey="label" tick={tick} minTickGap={30} />
            <YAxis tick={tick} />
            <Tooltip contentStyle={tooltipStyle} />
            <Line type="monotone" dataKey="value" name={chart.y_label} stroke={color} strokeWidth={2} dot={false} />
          </LineChart>
        ) : (
          <BarChart data={chart.data} margin={{ top: 10, right: 20, bottom: 50, left: 10 }}>
            <CartesianGrid stroke={grid} strokeDasharray="3 3" vertical={false} />
            <XAxis dataKey="label" tick={tick} angle={-30} textAnchor="end" interval={0} height={60} />
            <YAxis tick={tick} />
            <Tooltip contentStyle={tooltipStyle} cursor={{ fill: theme === "dark" ? "#27272a" : "#f4f4f5" }} />
            <Bar dataKey="value" name={chart.y_label} fill={color} radius={[4, 4, 0, 0]} />
          </BarChart>
        )}
      </ResponsiveContainer>
    </div>
  );
}
