/**
 * The two services the game reports to. Both belong to the owner of the game, are free, and
 * can be swapped here. Neither value is a secret. Leave one empty to switch that part off.
 */
export const OUTSIDE = {
  /** The first part of the address at https://www.goatcounter.com, for example 'yesterme' for yesterme.goatcounter.com. */
  counter: 'yesterme',
  /**
   * The "pre-filled link" of a Google Form with three short or long answer questions, answered with exactly these
   * words: rating, message and details. The words tell the game which is which. Players see the first two.
   */
  feedbackForm: 'https://docs.google.com/forms/d/e/1FAIpQLSdYMMZT0KvSo1G2SzhffYdH7n9P9qSzysmTMUPq-2X7tpge6w/viewform?usp=pp_url&entry.866609448=rating&entry.150866472=message&entry.421073590=details',
} as const;
