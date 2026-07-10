import logo from "@/assets/Tunisie_Telecom_Logo.png";

export function TunisieTelecomLogo() {
  return (
    <div className="w-full h-full">
      <img
        src={logo}
        alt="Tunisie Telecom logo"
        className="w-full h-full object-contain"
      />
    </div>
  );
}
