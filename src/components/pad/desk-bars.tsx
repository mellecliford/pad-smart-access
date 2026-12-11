import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

export function DeskBars({
  data,
  xKey,
  yKey,
  color = "#7ee0ff",
}: {
  data: Record<string, string | number>[];
  xKey: string;
  yKey: string;
  color?: string;
}) {
  if (data.length === 0) return null;
  return (
    <div className="pad-chart">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data}>
          <XAxis dataKey={xKey} tickLine={false} axisLine={false} />
          <YAxis tickLine={false} axisLine={false} width={40} allowDecimals={false} />
          <Tooltip />
          <Bar dataKey={yKey} radius={[2, 2, 0, 0]} fill={color} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
