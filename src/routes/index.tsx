import { createFileRoute } from "@tanstack/react-router";
import { CabinetPage } from "@/components/cabinet/cabinet-page";

export const Route = createFileRoute("/")({ component: Home });

function Home() {
  return <CabinetPage />;
}
