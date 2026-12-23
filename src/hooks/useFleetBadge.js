import useDriverData from "@/hooks/useDriverData";

/** Invitation de flotte ou document refusé : nombre affiché sur le Menu et sur la ligne Flotte. */
export default function useFleetBadge() {
  const { data } = useDriverData("/api/drivers/me/fleet", 60000);
  return data || { role: "", count: 0, name: "" };
}
