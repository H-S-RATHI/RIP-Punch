import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { network } from "hardhat";
import { parseUnits, zeroAddress } from "viem";

const SUPPLY = parseUnits("1000000000", 18);

describe("RIPPunch", async () => {
  const { viem } = await network.create();
  const [deployer, alice, bob] = await viem.getWalletClients();
  const deploy = () => viem.deployContract("RIPPunch");

  it("has the right name, symbol and decimals", async () => {
    const t = await deploy();
    assert.equal(await t.read.name(), "RIP Punch");
    assert.equal(await t.read.symbol(), "PUNCH");
    assert.equal(await t.read.decimals(), 18);
  });

  it("mints exactly 1 billion PUNCH, all to the deployer", async () => {
    const t = await deploy();
    assert.equal(await t.read.totalSupply(), SUPPLY);
    assert.equal(await t.read.balanceOf([deployer.account.address]), SUPPLY);
  });

  it("stores Punch's memorial and dates on-chain", async () => {
    const t = await deploy();
    assert.match(await t.read.MEMORIAL(), /Punch \(パンチくん\).*2025-07-26.*2026-12-11/);
    assert.equal(await t.read.BORN(), BigInt(Date.UTC(2025, 6, 26) / 1000));
    assert.equal(await t.read.DIED(), BigInt(Date.UTC(2026, 11, 11) / 1000));
  });

  it("has no owner, mint, pause or upgrade function", async () => {
    const t = await deploy();
    const names = t.abi.filter((x) => x.type === "function").map((x) => x.name);
    for (const banned of ["owner", "mint", "pause", "unpause", "upgradeTo", "upgradeToAndCall", "transferOwnership", "renounceOwnership"]) {
      assert.ok(!names.includes(banned), `found ${banned}`);
    }
  });

  it("transfers and emits Transfer", async () => {
    const t = await deploy();
    await viem.assertions.emitWithArgs(
      t.write.transfer([alice.account.address, 500n]), t, "Transfer",
      [deployer.account.address, alice.account.address, 500n],
    );
    assert.equal(await t.read.balanceOf([alice.account.address]), 500n);
  });

  it("cannot transfer more than the balance", async () => {
    const t = await deploy();
    await viem.assertions.revertWithCustomError(
      t.write.transfer([bob.account.address, 1n], { account: alice.account }), t, "ERC20InsufficientBalance",
    );
  });

  it("cannot transfer to the zero address", async () => {
    const t = await deploy();
    await viem.assertions.revertWithCustomError(t.write.transfer([zeroAddress, 1n]), t, "ERC20InvalidReceiver");
  });

  it("approve + transferFrom works and spends the allowance", async () => {
    const t = await deploy();
    await t.write.approve([alice.account.address, 100n]);
    await t.write.transferFrom([deployer.account.address, bob.account.address, 60n], { account: alice.account });
    assert.equal(await t.read.balanceOf([bob.account.address]), 60n);
    assert.equal(await t.read.allowance([deployer.account.address, alice.account.address]), 40n);
    await viem.assertions.revertWithCustomError(
      t.write.transferFrom([deployer.account.address, bob.account.address, 41n], { account: alice.account }), t, "ERC20InsufficientAllowance",
    );
  });

  it("anyone can burn their own PUNCH, and total supply goes down", async () => {
    const t = await deploy();
    await t.write.transfer([alice.account.address, 1000n]);
    await t.write.burn([400n], { account: alice.account });
    assert.equal(await t.read.balanceOf([alice.account.address]), 600n);
    assert.equal(await t.read.totalSupply(), SUPPLY - 400n);
  });

  it("nobody can burn someone else's PUNCH without approval", async () => {
    const t = await deploy();
    await viem.assertions.revertWithCustomError(
      t.write.burnFrom([deployer.account.address, 1n], { account: bob.account }), t, "ERC20InsufficientAllowance",
    );
  });
});
