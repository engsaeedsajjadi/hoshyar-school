"use client";
import { Printer } from "lucide-react";
import { Button } from "@/components/ui";
export const PrintButton = () => <Button variant="outline" className="no-print" onClick={() => window.print()}><Printer aria-hidden />چاپ</Button>;
