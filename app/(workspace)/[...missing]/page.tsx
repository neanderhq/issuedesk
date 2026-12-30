import { notFound } from "next/navigation";

/** Every other address: the shell stays, with a way back. */
export default function MissingPage() {
  notFound();
}
