import { buildModule } from "@nomicfoundation/hardhat-ignition/modules";

export default buildModule("RIPPunchModule", (m) => ({ punch: m.contract("RIPPunch") }));
