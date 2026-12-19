import { Navigate, Route, Routes } from "react-router-dom";
import { AppLayout } from "./layouts/AppLayout";
import { CodingPage, EnglishPage, GeneralPage, ImagePage } from "./pages/ChatPages";
import { DataPage } from "./pages/DataPage";
import { DocumentsPage } from "./pages/DocumentsPage";
import { HistoryPage } from "./pages/HistoryPage";
import { SettingsPage } from "./pages/SettingsPage";
import { ToolsPage } from "./pages/ToolsPage";

export default function App() {
  return (
    <Routes>
      <Route element={<AppLayout />}>
        <Route index element={<Navigate to="/chat" replace />} />
        <Route path="chat/:id?" element={<GeneralPage />} />
        <Route path="coding/:id?" element={<CodingPage />} />
        <Route path="english/:id?" element={<EnglishPage />} />
        <Route path="documents/:id?" element={<DocumentsPage />} />
        <Route path="data/:id?" element={<DataPage />} />
        <Route path="image/:id?" element={<ImagePage />} />
        <Route path="tools" element={<ToolsPage />} />
        <Route path="history" element={<HistoryPage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="*" element={<Navigate to="/chat" replace />} />
      </Route>
    </Routes>
  );
}
