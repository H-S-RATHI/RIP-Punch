// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC20Burnable} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Burnable.sol";

/// @title RIP Punch
/// @notice A memorial token for Punch (パンチくん), a Japanese macaque at Ichikawa City Zoo, Japan.
///         Abandoned by his mother, he found comfort in an orangutan plushie and in the hearts of millions.
///         Born July 26, 2025. Died December 11, 2026.
/// @dev Fixed supply, minted once at deploy. No owner, no mint, no pause, no upgrade:
///      nobody, including the deployer, can change this contract after deployment.
///      This token promises nothing. It is a remembrance, not an investment.
contract RIPPunch is ERC20, ERC20Burnable {
    string public constant MEMORIAL =
        unicode"In memory of Punch (パンチくん), Japanese macaque. Born 2025-07-26, died 2026-12-11. #HangInTherePunch";
    uint256 public constant BORN = 1753488000; // 2025-07-26 00:00:00 UTC
    uint256 public constant DIED = 1796947200; // 2026-12-11 00:00:00 UTC

    constructor() ERC20("RIP Punch", "PUNCH") {
        _mint(msg.sender, 1_000_000_000 * 10 ** decimals());
    }
}
