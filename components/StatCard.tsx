import Image from "next/image";

type StatCardProps = {
  type: "appointments" | "pending" | "cancelled" | "completed" | "no_show";
  count: number | "Hidden";
  label: string;
  icon: string;
};

export const StatCard = ({ count = 0, label, icon, type }: StatCardProps) => {
  return (
    <article className="cp-stat-card">
      <span className={`cp-stat-icon cp-stat-icon-${type}`}>
        <Image src={icon} height={22} width={22} alt="" aria-hidden="true" />
      </span>
      <span className="cp-stat-copy">
        <span className="cp-stat-label">{label}</span>
        <span className="cp-stat-value">{typeof count === "number" ? count.toLocaleString() : count}</span>
      </span>
    </article>
  );
};
