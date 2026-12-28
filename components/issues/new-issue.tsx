"use client";

import { useContext } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { IssueOrigin, newIssue, openIssue } from "./issue-address";

export function NewIssueButton() {
  const origin = useContext(IssueOrigin);
  return <Button type="button" onClick={(event) => { origin.trigger = event.currentTarget; openIssue(newIssue); }}><Plus />New issue</Button>;
}
